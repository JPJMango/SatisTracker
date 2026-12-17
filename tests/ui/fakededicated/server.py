#!/usr/bin/env python3
"""Nachgebauter Satisfactory Dedicated Server (HTTPS-API laut DedicatedServerAPIDocs.md) zum Testen von SatisTracker.

Aufruf: python3 server.py [--port 8443] [--token TEST-TOKEN] [--save-dir ORDNER] [--pascal] [--newcert] [--cert-dir ORDNER]
- HTTPS mit selbst signiertem Zertifikat (openssl, wird beim ersten Start erzeugt und danach wiederverwendet; --newcert erzeugt ein neues,
  um ein geändertes Zertifikat zu testen). Der Fingerprint steht beim Start in der Ausgabe.
- POST /api/v1 mit {"function": ..., "data": {...}}; Header Authorization: Bearer <token> (HealthCheck braucht keinen).
- Antwortet auf HealthCheck, QueryServerState, EnumerateSessions, DownloadSaveGame. Alles andere: 404 function_not_found.
- Spielstände werden zur Laufzeit aus dem Spielordner geliefert (Standard: erster Ordner unter %LOCALAPPDATA%\\FactoryGame\\Saved\\SaveGames),
  nichts davon liegt im Repo. Je Dateiname-Präfix (vor dem ersten „_“) eine Sitzung.
- --pascal: Feldnamen wie in der Doku (PascalCase) statt camelCase wie beim echten Server.
Fehlerformat: {"errorCode": "...", "errorMessage": "..."}.
"""
import argparse, glob, hashlib, json, os, ssl, subprocess, sys, tempfile, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def default_save_dir():
    root = os.path.join(os.environ.get('LOCALAPPDATA', os.path.expanduser('~/.local/share')), 'FactoryGame', 'Saved', 'SaveGames')
    dirs = sorted((d for d in glob.glob(os.path.join(root, '*')) if os.path.isdir(d)), key=os.path.getmtime, reverse=True)
    return dirs[0] if dirs else ''


def make_cert(cert_dir, new):
    os.makedirs(cert_dir, exist_ok=True)
    crt, key = os.path.join(cert_dir, 'cert_chain.pem'), os.path.join(cert_dir, 'private_key.pem')
    if new or not (os.path.exists(crt) and os.path.exists(key)):
        subprocess.run(['openssl', 'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '30',
                        '-subj', '/CN=fake-dedicated', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1', '-keyout', key, '-out', crt],
                       check=True, capture_output=True)
    der = ssl.PEM_cert_to_DER_cert(open(crt).read())
    fp = ':'.join('%02X' % b for b in hashlib.sha256(der).digest())
    return crt, key, fp


def sessions(save_dir):
    by = {}
    for f in glob.glob(os.path.join(save_dir, '*.sav')):
        stem = os.path.splitext(os.path.basename(f))[0]
        by.setdefault(stem.split('_')[0], []).append((stem, f))
    out = []
    for name, files in sorted(by.items()):
        heads = []
        for stem, f in sorted(files):
            t = time.gmtime(os.path.getmtime(f))
            heads.append({'SaveVersion': 53, 'BuildVersion': 400000, 'SaveName': stem, 'MapName': 'Persistent_Level', 'MapOptions': '', 'SessionName': name,
                          'PlayDurationSeconds': int(os.path.getmtime(f)) % 100000, 'SaveDateTime': time.strftime('%Y.%m.%d-%H.%M.%S', t),
                          'IsModdedSave': False, 'IsEditedSave': False, 'IsCreativeModeEnabled': False})
        out.append({'SessionName': name, 'SaveHeaders': heads})
    return out


def lower_first(o):
    if isinstance(o, dict):
        return {k[:1].lower() + k[1:]: lower_first(v) for k, v in o.items()}
    if isinstance(o, list):
        return [lower_first(v) for v in o]
    return o


def make_handler(args):
    class H(BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'

        def log_message(self, fmt, *a):
            if args.verbose:
                sys.stderr.write('[fake] ' + fmt % a + '\n')

        def send_json(self, code, body):
            b = json.dumps(body).encode()
            self.send_response(code)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(b)))
            self.send_header('Connection', 'close')
            self.end_headers()
            self.wfile.write(b)

        def reply(self, data):
            self.send_json(200, {'data': data if args.pascal else lower_first(data)})

        def error(self, code, ecode, msg):
            self.send_json(code, {'errorCode': ecode, 'errorMessage': msg})

        def do_POST(self):
            n = int(self.headers.get('Content-Length') or 0)
            try:
                req = json.loads(self.rfile.read(n) or b'{}')
            except ValueError:
                return self.send_json(400, {'errorCode': 'bad_request', 'errorMessage': 'kein JSON'})
            if self.path.rstrip('/') != '/api/v1':
                return self.error(404, 'function_not_found', 'Pfad unbekannt')
            fn, data = req.get('function'), req.get('data') or {}
            if fn == 'HealthCheck':
                return self.reply({'Health': 'healthy', 'ServerCustomData': ''})
            if fn not in ('QueryServerState', 'EnumerateSessions', 'DownloadSaveGame'):
                return self.error(404, 'function_not_found', 'Funktion unbekannt: %s' % fn)
            if self.headers.get('Authorization', '') != 'Bearer ' + args.token:
                return self.error(401, 'insufficient_scope' if self.headers.get('Authorization') else 'unauthorized', 'Token fehlt oder ungültig')
            if fn == 'QueryServerState':
                ss = sessions(args.save_dir)
                return self.reply({'ServerGameState': {'ActiveSessionName': ss[0]['SessionName'] if ss else '', 'NumConnectedPlayers': 2, 'PlayerLimit': 4,
                                                       'TechTier': 5, 'ActiveSchematic': 'Schematic_5-2_C', 'GamePhase': '/Game/FactoryGame/GamePhases/GP_Project_Assembly_Phase_2.GP_Project_Assembly_Phase_2',
                                                       'IsGameRunning': True, 'TotalGameDuration': 123456, 'IsGamePaused': False, 'AverageTickRate': 29.8, 'AutoLoadSessionName': ''}})
            if fn == 'EnumerateSessions':
                return self.reply({'Sessions': sessions(args.save_dir), 'CurrentSessionIndex': 0})
            name = str(data.get('SaveName', ''))
            path = os.path.join(args.save_dir, os.path.basename(name) + '.sav')
            if not name or not os.path.isfile(path):
                return self.error(404, 'file_not_found', 'Spielstand nicht gefunden: %s' % name)
            size = os.path.getsize(path)
            self.send_response(200)
            self.send_header('Content-Type', 'application/octet-stream')
            self.send_header('Content-Disposition', 'attachment; filename="%s.sav"' % os.path.basename(name))
            self.send_header('Content-Length', str(size))
            self.send_header('Connection', 'close')
            self.end_headers()
            with open(path, 'rb') as f:
                while True:
                    chunk = f.read(1 << 20)
                    if not chunk:
                        break
                    self.wfile.write(chunk)

        def do_GET(self):
            self.error(404, 'function_not_found', 'nur POST /api/v1')
    return H


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=8443)
    ap.add_argument('--token', default='TEST-TOKEN')
    ap.add_argument('--save-dir', default=default_save_dir())
    ap.add_argument('--cert-dir', default=os.path.join(tempfile.gettempdir(), 'gw-fakededicated-cert'))
    ap.add_argument('--newcert', action='store_true')
    ap.add_argument('--pascal', action='store_true')
    ap.add_argument('--verbose', action='store_true')
    args = ap.parse_args()
    if not args.save_dir or not glob.glob(os.path.join(args.save_dir, '*.sav')):
        sys.exit('Kein Spielstand gefunden. --save-dir angeben.')
    crt, key, fp = make_cert(args.cert_dir, args.newcert)
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(crt, key)
    srv = ThreadingHTTPServer(('127.0.0.1', args.port), make_handler(args))
    srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
    print(json.dumps({'port': args.port, 'fingerprint': fp, 'token': args.token, 'saveDir': args.save_dir}), flush=True)
    srv.serve_forever()


if __name__ == '__main__':
    main()
