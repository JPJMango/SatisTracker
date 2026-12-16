# Nachgebauter FRM-Webserver zum Testen der Oberfläche (Daten aus dem eigenen Spielstand abgeleitet).
import json, sys, io, random, zlib, struct
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
D = json.load(open(sys.argv[1]))['datasets']
ov = {r['key']: r['value'] for r in D['overview']}
items = {i['id']: i for i in D['items']}
def png(color):
    w = h = 32
    raw = b''.join(b'\x00' + bytes(color) * w for _ in range(h))
    def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b'')
def prod():
    out = []
    for b in D['balance']:
        if not b.get('itemId'): continue
        p, c = b['produced'], b['consumed']
        f = random.uniform(0.85, 1.0)
        out.append({'Name': b['item'], 'ClassName': b['itemId'], 'ProdPerMin': '', 'ProdPercent': 90, 'ConsPercent': 90,
                    'CurrentProd': p * f, 'MaxProd': p, 'CurrentConsumed': min(c, p * f) if p else c * 0.6, 'MaxConsumed': c, 'Type': 'Pipe' if b['unit'] != '/min' else 'Belt'})
    return out
def power():
    cap = ov['capGW'] * 1000; cons = ov['consSnap'] * 1000 * random.uniform(.97, 1.03)
    return [{'CircuitGroupID': 1, 'PowerProduction': cons, 'PowerConsumed': cons, 'PowerCapacity': cap, 'PowerMaxConsumed': ov['consMax'] * 1000,
             'BatteryInput': 0, 'BatteryOutput': 0, 'BatteryDifferential': 0, 'BatteryPercent': 0, 'BatteryCapacity': 0, 'BatteryTimeEmpty': '00:00:00',
             'BatteryTimeFull': '00:00:00', 'AssociatedCircuits': [1], 'FuseTriggered': False},
            {'CircuitGroupID': 2, 'PowerProduction': 300, 'PowerConsumed': 300, 'PowerCapacity': 558, 'PowerMaxConsumed': 420,
             'BatteryInput': 0, 'BatteryOutput': 0, 'BatteryDifferential': -12, 'BatteryPercent': 64, 'BatteryCapacity': 500, 'BatteryTimeEmpty': '01:12:00',
             'BatteryTimeFull': '00:00:00', 'AssociatedCircuits': [2], 'FuseTriggered': False}]
def players():
    return [{'ID': 'p' + str(i), 'Name': p['name'], 'ClassName': 'Char_Player_C', 'location': {'x': p['x'] * 100 + random.uniform(-500, 500), 'y': p['y'] * 100, 'z': p['z'] * 100, 'rotation': 0},
             'Online': True, 'PlayerHP': 100, 'Dead': False, 'Inventory': []} for i, p in enumerate(D['players'])]
def elev():
    return [{'ID': 'e', 'Name': 'Space Elevator', 'ClassName': 'Build_SpaceElevator_C', 'location': {'x': 0, 'y': 0, 'z': 0},
             'CurrentPhase': [{'Name': e['item'], 'ClassName': e['itemId'], 'Amount': 0, 'RemainingCost': e['need'] - 37, 'TotalCost': e['need']} for e in D['elevator']],
             'FullyUpgraded': False, 'UpgradeReady': False}]
def factory():
    out = []
    for r in D['production']:
        for k in range(int(r['machines'])):
            stopped = k < r.get('idle', 0)
            out.append({'ID': r['id'] + str(k), 'Name': r['machine'], 'ClassName': 'Build_X_C', 'location': {'x': 0, 'y': 0, 'z': 0}, 'Recipe': r['recipe'],
                        'production': [{'Name': items.get(r['outputId'], {}).get('name', '?'), 'ClassName': r['outputId'], 'Amount': 1, 'CurrentProd': 0, 'MaxProd': 1}],
                        'ingredients': [], 'InputInventory': [], 'OutputInventory': [{'ClassName': r['outputId'], 'Amount': 100 if k % 2 else 3, 'MaxAmount': 100}] if stopped else [],
                        'IsConfigured': True, 'IsProducing': not stopped, 'IsPaused': False})
    return out
# Ressourcenknoten: Rohstoff und Reinheit aus der Position abgeleitet (gleich bei jedem Aufruf), Lage und belegt/frei aus dem Spielstand
RES = [('Desc_OreIron_C', 'Iron Ore', 30), ('Desc_OreCopper_C', 'Copper Ore', 18), ('Desc_Stone_C', 'Limestone', 18), ('Desc_Coal_C', 'Coal', 10),
       ('Desc_OreGold_C', 'Caterium Ore', 6), ('Desc_Sulfur_C', 'Sulfur', 4), ('Desc_RawQuartz_C', 'Raw Quartz', 5), ('Desc_SAM_C', 'SAM', 3),
       ('Desc_OreBauxite_C', 'Bauxite', 4), ('Desc_OreUranium_C', 'Uranium', 2)]
def pick(k, n, i):
    h = zlib.crc32(('%s|%d|%d|%d' % (k, n['x'], n['y'], i)).encode())
    return h
def loc(n):
    return {'x': n['x'] * 100 + 12, 'y': n['y'] * 100 - 9, 'z': n['z'] * 100, 'rotation': 0}
PURITY = ['Impure', 'Normal', 'Pure']
def solid(n, i):
    h = pick('n', n, i)
    if n.get('e') and n['e']['t'] == 'Build_OilPump_C':
        return 'Desc_LiquidOil_C', 'Crude Oil', PURITY[h % 3]
    tot = sum(r[2] for r in RES); x = (h >> 4) % tot
    for cid, name, w in RES:
        if x < w: return cid, name, PURITY[(h >> 12) % 3]
        x -= w
def res_node():
    out = []
    for i, n in enumerate(D['nodes']):
        if n['k'] != 'n': continue
        cid, name, pur = solid(n, i)
        out.append({'ID': 'BP_ResourceNode%d' % i, 'Name': name, 'ClassName': cid, 'location': loc(n), 'Purity': pur, 'Exploited': bool(n['o']),
                    'NodeType': 'Node', 'EnumName': 'RP_' + ('Inpure' if pur == 'Impure' else pur)})
    return out
def res_well():
    out = []
    for i, n in enumerate(D['nodes']):
        if n['k'] != 'c': continue
        h = pick('c', n, i)
        cid, name = [('Desc_Water_C', 'Water'), ('Desc_LiquidOil_C', 'Crude Oil'), ('Desc_NitrogenGas_C', 'Nitrogen Gas')][h % 3]
        sats = [{'Name': name, 'ClassName': cid, 'location': loc(s), 'Purity': PURITY[pick('s', s, j) % 3], 'Exploited': bool(s['o'])}
                for j, s in enumerate(D['nodes']) if s['k'] == 's' and s.get('g') == i]
        out.append({'ID': 'BP_FrackingCore%d' % i, 'Name': name, 'ClassName': cid, 'location': loc(n), 'Exploited': bool(n['o']), 'Satellites': sats})
    return out
def res_geyser():
    return [{'ID': 'BP_ResourceNodeGeyser%d' % i, 'Name': 'Geyser', 'ClassName': 'BP_ResourceNodeGeyser_C', 'location': loc(n), 'Purity': PURITY[pick('g', n, i) % 3],
             'Exploited': bool(n['o'])} for i, n in enumerate(D['nodes']) if n['k'] == 'g']
ROUTES = {'/getResourceNode': res_node, '/getResourceWell': res_well, '/getResourceGeyser': res_geyser, '/getPower': power, '/getProdStats': prod, '/getSessionInfo': lambda: {'SessionName': 'Testwelt', 'IsPaused': False},
          '/getPlayer': players, '/getSpaceElevator': elev, '/getFactory': factory}
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path.startswith('/Icons/'):
            cid = self.path[7:-4]
            h = zlib.crc32(cid.encode())
            body = png(((h >> 16) & 255, (h >> 8) & 255, h & 255)); ct = 'image/png'
        elif self.path in ROUTES:
            body = json.dumps(ROUTES[self.path]()).encode(); ct = 'application/json'
        else:
            self.send_response(404); self.send_header('Access-Control-Allow-Origin', '*'); self.end_headers(); return
        self.send_response(200); self.send_header('Content-Type', ct); self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body)
ThreadingHTTPServer(('127.0.0.1', int(sys.argv[2])), H).serve_forever()
