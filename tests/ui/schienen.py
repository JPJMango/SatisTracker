"""Schienenplaner: Geometrie aller Vorlagen (jedes Gleisende schließt an, kein Radius unter 17 m, Signale an Gleisstößen, Rechts- und
Linksverkehr, 1/3/8 Wagen, alle Streckenarten und Vorschläge), dann Bedienung auf der Karte mit der Maus, Prüfungen, Speichern."""
import json, os, sys
BASE = os.environ.get('GW_TEST_URL', 'http://127.0.0.1:8765')
OUT = os.environ.get('GW_TEST_OUT')
from playwright.sync_api import sync_playwright

KERN = r"""() => {
const G = window.gwGleis, D = Math.PI / 180, fehler = []; let n = 0; const F = (m) => fehler.push(m);
// alle Enden: Partner mit passender Richtung; Radius; Signale auf Gleisende
function pruef(name,N,offen){n++;const E=[];N.g.forEach((g,i)=>{const p=g.p,h1=G.dir(p[0],p[1]),h2=G.dir(p[p.length-2],p[p.length-1]);E.push({q:p[0],h:h1,g:i,t:'v'},{q:p[p.length-1],h:h2,g:i,t:'n'});
 let r=1e9;for(let j=1;j<p.length-1;j++){const a=Math.abs(G.norm(G.dir(p[j],p[j+1])-G.dir(p[j-1],p[j])))*D,l=(Math.hypot(p[j][0]-p[j-1][0],p[j][1]-p[j-1][1])+Math.hypot(p[j+1][0]-p[j][0],p[j+1][1]-p[j][1]))/2;if(a>.02){const R=l/a;if(R<r)r=R}}
 if(r<16.5&&!N.warn.some(w=>/eng/.test(w.t)))F(name+' Radius '+r.toFixed(1)+' '+(g.n?'Knoten':'Strecke'));if(p.some(q=>!isFinite(q[0]+q[1])))F(name+' NaN')});
 let lose=0;E.forEach(e=>{const ok=E.some(f=>{if(f===e||Math.hypot(f.q[0]-e.q[0],f.q[1]-e.q[1])>.6)return false;const d=Math.abs(G.norm(f.h-e.h));return e.t!==f.t?d<14:(!N.g[e.g].e||!N.g[f.g].e)&&d>166});if(!ok)lose++});
 if(lose!==offen)F(name+' lose Enden '+lose+' statt '+offen+' | '+N.warn.map(w=>w.t).slice(0,3)+' | '+N.e.map(x=>Math.round(x.len)+'/'+Math.round(x.r)));
 N.s.forEach(s=>{if(!E.some(e=>Math.hypot(e.q[0]-s.x,e.q[1]-s.y)<.6)&&!N.g.some(g=>g.e&&g.p.some((q,j)=>j&&Math.hypot(q[0]-s.x,q[1]-s.y)<7)))F(name+' Signal ohne Gleis '+s.t)});
 // Kein Bahnhof in einem Pfadblock: von jedem Bahnsteig rückwärts muss das erste Signal ein Blocksignal sein
 N.b.forEach(b=>{const nah=(q,x,y)=>Math.hypot(q[0]-x,q[1]-y)<.8,Q=[],ges=new Set();N.g.forEach((g,i)=>{for(let j=1;j<g.p.length;j++){const a=g.p[j-1],c=g.p[j],l=Math.hypot(c[0]-a[0],c[1]-a[1])||1,t=((b.x-a[0])*(c[0]-a[0])+(b.y-a[1])*(c[1]-a[1]))/l/l;if(t>=0&&t<=1&&Math.abs((b.x-a[0])*(c[1]-a[1])-(b.y-a[1])*(c[0]-a[0]))/l<1){Q.push([i,1]);if(!g.e)Q.push([i,-1]);return}}});
  while(Q.length){const[i,r]=Q.pop();if(ges.has(i+'/'+r))continue;ges.add(i+'/'+r);const p=r>0?N.g[i].p:N.g[i].p.slice().reverse(),h=G.dir(p[0],p[1]),s=N.s.filter(s=>nah(p[0],s.x,s.y)&&Math.abs(G.norm(s.h-h))<20);if(s.some(s=>s.t==='p')&&!s.some(s=>s.t==='b')){F(name+' Bahnhof im Pfadblock');break}if(s.length)continue;
   N.g.forEach((g,j)=>{if(j!==i&&nah(g.p[g.p.length-1],p[0][0],p[0][1])&&Math.abs(G.norm(G.dir(g.p[g.p.length-2],g.p[g.p.length-1])-h))<20)Q.push([j,1]);if(j!==i&&!g.e&&nah(g.p[0],p[0][0],p[0][1])&&Math.abs(G.norm(G.dir(g.p[1],g.p[0])-h))<20)Q.push([j,-1])})}})
}
const k=(id,x,y,typ,o)=>Object.assign({id,x,y,z:50,typ,name:id},o),e=(id,a,b,art,o)=>Object.assign({id,a,b,art},o);
for(const seite of['r','l'])for(const wagen of[1,3,8]){const P=(K,S)=>({seite,loks:2,wagen,k:K,s:S}),nm=(x)=>x+' '+seite+wagen;
 for(const t of['schleife','warte','kopf','kreiselend'])for(const K of[1,2,3])for(const art of['zwei','eins','vier']){const N=G.netz(P([k('a',0,0,t,{K}),k('b',4500,900,'wende')],[e('s','a','b',art)]));pruef(nm(t+K+art),N,t==='kopf'?K:0);if(N.warn.length)F(nm(t+K+art)+' '+N.warn.map(w=>w.t))}
 {const N=G.netz(P([k('a',0,0,'pendel'),k('b',2000,300,'pendel')],[e('s','a','b','eins',{aus:0})]));pruef(nm('pendel'),N,2)}
 {const N=G.netz(P([k('a',0,0,'pendel'),k('b',3000,300,'schleife')],[e('s','a','b','zwei',{ueb:2})]));pruef(nm('pendelzwei'),N,1)}
 for(const t of['durch','gross','stich','kreiselhalt'])for(const K of[1,2,3])for(const art of['zwei','eins'])for(const flip of[0,1]){const N=G.netz(P([k('a',-4000,500,'wende'),k('m',0,0,t,{K,flip}),k('b',4000,900,'wende')],[e('s','a','m',art,{ueb:1}),e('t','b','m',art)]));pruef(nm(t+K+art+flip),N,0);if(N.warn.length)F(nm(t+K+art+flip)+' '+N.warn.map(w=>w.t))}
 for(const t of['kreuz','kreisel'])for(const m of[3,4])for(const w0 of[0,20,50]){const K=[k('m',0,0,t)],S=[];for(let i=0;i<m;i++){const w=(w0+i*90+(i%2)*18)*D;K.push(k('p'+i,3000*Math.cos(w),3000*Math.sin(w),'schleife'));S.push(i%2?e('s'+i,'m','p'+i,'zwei'):e('s'+i,'p'+i,'m','eins',{aus:2}))}const N=G.netz(P(K,S));pruef(nm(t+m+'/'+w0),N,0);if(N.warn.length)F(nm(t+m)+' '+N.warn.map(x=>x.t))}
 {const N=G.netz(P([k('a',0,0,'schleife'),k('m',2000,900,'punkt'),k('c',3000,900,'wendekreisel'),k('b',5000,0,'schleife')],[e('s','a','m','zwei'),e('t','m','c','eins'),e('u','c','b','zwei')]));pruef(nm('punkte'),N,0)}
 for(const L of[2,3,5,7]){const K=[];for(let i=0;i<L;i++)K.push(k('h'+i,i*1500,(i*977%1900),'schleife'));G.vorschlaege(P(K,[])).forEach(v=>{const N=G.netz(P(v.k,v.s));pruef(nm(L+v.key),N,v.key==='pendel'?2:0);const w=N.warn.filter(x=>x.hart);if(w.length)F(nm(L+v.key)+' '+w.map(x=>x.t));})}
}
{const N=G.netz({seite:'r',loks:1,wagen:3,k:[k('A',0,0,'schleife'),k('x',900,0,'kreuz'),k('B',1800,0,'punkt'),k('C',900,900,'schleife')],s:[e('1','A','x','zwei'),e('2','x','B','zwei'),e('3','x','C','zwei')]});if(!N.warn.some(w=>/Offenes Ende/.test(w.t)))F('offenes Ende nicht gemeldet')}
{const w=G.umweg({x:0,y:0},{x:6000,y:500},(x,y)=>Math.abs(x-3000)<300&&Math.abs(y)<900?8:1);if(!w.length||w.some(p=>Math.abs(p[0]-3000)<250&&Math.abs(p[1])<850))F('Umweg geht durch das Hindernis')}
return {n, fehler: fehler.slice(0, 20)};
}"""
fails, errs = [], []
def check(name, ok, info=''):
    print('ok  ' if ok else 'FEHL', name, info if not ok else '')
    if not ok: fails.append(name)

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1440, 'height': 1000}); pg.set_default_timeout(8000)
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("if (!localStorage.getItem('gw-tour-v1')) { localStorage.setItem('gw-tour-v1', '{\"done\":true}'); localStorage.setItem('gw-neu-v1', '99.0.0'); } sessionStorage.setItem('gw-start-v1', '1')")
    pg.goto(BASE + '/index.html#karte')
    BEREIT = "() => window.gwMainMap && gwMainMap.P && gwMainMap.W && document.querySelector('.gw-gl-knopf')"
    pg.wait_for_function(BEREIT, timeout=20000); pg.wait_for_timeout(700)
    ev = pg.evaluate
    r = ev(KERN)
    check(f"Geometrie von {r['n']} Netzen", r['n'] > 500 and not r['fehler'], r['fehler'])

    pan = pg.locator('.gw-gl')
    plan = lambda: ev("() => gwSchienen.plan()")
    warn = lambda: ev("() => gwSchienen.netz().warn.map(w => w.t)")
    def bild(n):
        if OUT: os.makedirs(OUT, exist_ok=True); pg.wait_for_timeout(300); pg.screenshot(path=f'{OUT}/{n}.png')
    def xy(x, y):
        q = ev("([x, y]) => { const r = gwMainMap.canvas.getBoundingClientRect(), s = gwMainMap.toScreen(x, y); return [r.left + s[0], r.top + s[1]]; }", [x, y]); return q
    def klick(x, y): pg.mouse.move(*xy(x, y)); pg.mouse.click(*xy(x, y)); pg.wait_for_timeout(60)
    def zieh(a, z):
        pg.mouse.move(*xy(*a)); pg.mouse.down(); e = xy(*z); pg.mouse.move(*e, steps=6); pg.mouse.up(); pg.wait_for_timeout(100)
    pg.click('.gw-gl-knopf')
    check('Planer öffnet, Werkzeug „Station“ ist an', pan.is_visible() and pan.locator('[data-v=station]').get_attribute('aria-pressed') == 'true')
    ev("() => gwMainMap.fit([-3200, 4200, -3700, 3700], 0.9, true, true)"); pg.wait_for_timeout(300)
    klick(-1300, -600); klick(700, 900); klick(3000, -600)
    q = plan()
    check('drei Klicks: drei Stationen, zwei Strecken', len(q['k']) == 3 and len(q['s']) == 2, q)
    check('jeder kommt zurück', warn() == [], warn())
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    check('Esc beendet erst die Strecke, dann das Werkzeug', pan.is_visible() and pan.locator('[data-v=wahl]').get_attribute('aria-pressed') == 'true')

    # Vorschläge
    keys = ev("() => [...document.querySelectorAll('.gw-gl-karte')].map(b => b.dataset.key)")
    check('Vorschläge', keys == ['zwei', 'misch', 'eins', 'ring', 'vier'], keys)
    for k in keys:
        pan.locator(f'.gw-gl-karte[data-key={k}]').click(); pg.wait_for_timeout(120)
        hart = ev("() => gwSchienen.netz().warn.filter(w => w.hart).map(w => w.t)")
        check(f'Vorschlag {k}: keine Probleme', hart == [], hart)
        bild('v-' + k)
    pan.locator('.gw-gl-karte[data-key=misch]').click(); pg.wait_for_timeout(100)
    arten = {s['art'] for s in plan()['s']}
    check('Mischverkehr: zwei- und eingleisig mit Kreuzung', arten == {'zwei', 'eins'} and any(k['typ'] == 'kreuz' for k in plan()['k']), plan())
    pg.keyboard.press('Control+z')
    check('Strg+Z nimmt den Vorschlag zurück', {s['art'] for s in plan()['s']} == {'vier'})
    pan.locator('.gw-gl-karte[data-key=zwei]').click(); pg.wait_for_timeout(100)

    # Kreuzung mitten in die Strecke, dritter und vierter Arm
    m = ev("() => { const e = gwSchienen.netz().e[0], q = e.bei(e.len * 0.5); return [q.x, q.y]; }")
    pan.locator('[data-v=punkt]').click(); klick(*m)
    check('Klick auf die Strecke teilt sie', len(plan()['k']) == 4 and len(plan()['s']) == 3, len(plan()['s']))
    pan.locator('[data-v=station]').click(); klick(m[0] + 500, m[1] - 1100)
    n3 = ev("() => { const n = [...gwSchienen.netz().n.values()].find(n => n.grad === 3); return n && n.typ; }")
    check('dritter Arm: 3-teilige Kreuzung', n3 == 'kreuz', n3)
    pg.keyboard.press('Escape'); klick(*m); klick(m[0] - 500, m[1] + 1100); pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    check('vierter Arm: 4-teilige Kreuzung', ev("() => [...gwSchienen.netz().n.values()].some(n => n.grad === 4 && n.typ === 'kreuz')"))
    check('auch danach kommt jeder zurück', not ev("() => gwSchienen.netz().warn.some(w => w.hart)"), warn())
    klick(*m); check('Kreuzung wählbar, Kreisel und Kreuzung zur Wahl', sorted(ev("() => [...document.querySelectorAll('.gw-gl-typ')].map(b => b.dataset.typ)")) == ['kreisel', 'kreuz'])
    pan.locator('.gw-gl-typ[data-typ=kreisel]').click(); check('Kreisel gewählt', any(k['typ'] == 'kreisel' for k in plan()['k']))
    ev("([x, y]) => gwMainMap.fit([x - 160, x + 160, y - 110, y + 110], 0.9, true, true)", m); bild('kreisel')
    pan.locator('.gw-gl-typ[data-typ=kreuz]').click(); bild('kreuz')

    # Signalseite: Rechtsverkehr rechts vom Gleis, Linksverkehr gespiegelt
    ein = """() => { const n = gwSchienen.netz(), k = [...n.n.values()].find(x => x.grad === 4).k; return n.s.filter(s => s.n === k.id && s.t === 'p').map(s => { const w = s.h * Math.PI / 180; return Math.sign((s.x - k.x) * -Math.sin(w) + (s.y - k.y) * Math.cos(w)); }); }"""
    a = ev(ein); pan.locator('[data-v=l]').click(); z = ev(ein); pan.locator('[data-v=r]').click()
    check('Einfahrten: rechts bei Rechtsverkehr, links bei Linksverkehr', a == [1] * 4 and z == [-1] * 4, [a, z])

    # Ziehen, Biegen, Löschen
    ev("() => gwMainMap.fit([-3200, 4200, -3700, 3700], 0.9, true, true)"); pg.wait_for_timeout(250)
    s0 = plan()['k'][0]; t0 = ev("() => gwMainMap.t.toString()")
    zieh((s0['x'], s0['y']), (s0['x'] + 200, s0['y'] - 500)); s1 = plan()['k'][0]
    check('Station ziehen verschiebt sie, nicht die Karte', abs(s1['x'] - s0['x'] - 200) < 60 and abs(s1['y'] - s0['y'] + 500) < 60 and ev("() => gwMainMap.t.toString()") == t0, [s0, s1])
    m = ev("() => { const e = gwSchienen.netz().e.find(e => e.len > 500), q = e.bei(e.len * 0.5); return [q.x, q.y, e.s.id]; }")
    klick(m[0], m[1]); zieh((m[0], m[1]), (m[0] + 100, m[1] + 400))
    via = lambda: next((s['via'] for s in plan()['s'] if s['id'] == m[2]), None)
    check('Strecke ziehen biegt sie', via() and len(via()) == 1, via())
    pg.keyboard.press('Delete'); check('Entf löscht den Zwischenpunkt', via() == [], via())
    pg.keyboard.press('Delete'); check('Entf löscht die Strecke', via() is None)
    check('fehlende Verbindung wird gemeldet', any('nicht verbunden' in w for w in warn()), warn())
    pg.keyboard.press('Control+z')
    zug = lambda n, v: (pan.get_by_label(n, exact=True).fill(str(v)), pan.get_by_label(n, exact=True).press('Enter'), pg.wait_for_timeout(120))
    vor = ev("() => gwSchienen.netz().sum.plattform"); zug('Wagen je Zug', 6)
    check('mehr Wagen: mehr Plattformen', ev("() => gwSchienen.netz().sum.plattform") == vor * 2, vor)
    check('unbekannte Höhe wird genannt', 'Höhe unbekannt' in pan.inner_text())
    klick(s1['x'], s1['y']); zug('Höhe in Metern', 700)
    check('Höhe von Hand bleibt', plan()['k'][0]['z'] == 700, plan()['k'][0])
    ev("() => gwSchienen.setzen({k: [{id: 'a', x: 0, y: 0, z: 0, typ: 'schleife'}, {id: 'b', x: 1200, y: 0, z: 500, typ: 'schleife'}], s: [{id: 's', a: 'a', b: 'b', art: 'zwei'}]})")
    check('zu steil wird gemeldet', any('zu steil' in w for w in warn()), warn())

    # Jede Stationsart einmal in groß
    for typ in ('schleife', 'warte', 'kopf', 'kreiselend', 'durch', 'gross', 'stich', 'kreiselhalt'):
        mitte = typ in ('durch', 'gross', 'stich', 'kreiselhalt')
        ev("""([typ, mitte]) => gwSchienen.setzen({name: 'Bild', seite: 'r', loks: 2, wagen: 3, k: [{id: 'a', x: 0, y: 0, typ, name: 'Halt'}, {id: 'b', x: 2500, y: 0, typ: 'wende'}, ...(mitte ? [{id: 'c', x: -2500, y: 0, typ: 'wende'}] : [])],
          s: [...(mitte ? [{id: 't', a: 'c', b: 'a', art: 'zwei'}] : []), {id: 's', a: 'a', b: 'b', art: 'zwei'}]})""", [typ, mitte])
        check(f'{typ}: ohne Meldung', warn() == [], warn())
        check(f'{typ}: Bahnsteige mit 5 Plattformen (2 Loks, 3 Wagen)', ev("() => gwSchienen.netz().b.length > 0 && gwSchienen.netz().b.every(b => b.n === 5)"))
        if OUT: ev("() => { const r = gwSchienen.netz().n.get('a').r * 1.1; gwMainMap.fit([-r * 1.7, r, -r * .6, r * .6], 0.95, true, true); }"); bild('t-' + typ)
    pg.wait_for_timeout(400); pg.reload(); pg.wait_for_function(BEREIT, timeout=20000)
    check('zweite Lok: leere Plattform zählt', ev("() => { gwSchienen.setzen(gwSchienen.plan()); const s = gwSchienen.netz().sum; return s.leer === s.bahnhof && s.plattform === s.bahnhof * 3; }"))
    check('Plan bleibt nach Neustart', plan()['name'] == 'Bild' and len(plan()['k']) == 3)
    pg.keyboard.press('Control+k'); pg.fill('.gw-sx-in', 'schienen'); pg.keyboard.press('Enter'); pg.wait_for_timeout(700)
    check('Strg+K öffnet den Schienenplaner', pan.is_visible())
    for v in ('frei', 'schiene'):
        ev("v => gwSchienen.setzen({k: [{id: 'a', x: -2632, y: -1064, typ: 'schleife'}, {id: 'b', x: -1768, y: 1944, typ: 'schleife'}], s: []})", v)
        pan.get_by_label('Verlauf der Strecken', exact=True).select_option(v); pan.locator('.gw-gl-karte[data-key=zwei]').click(); pg.wait_for_timeout(150)
        check(f'Verlauf {v}: weicht ab, ohne Problem', len(plan()['s'][0]['via']) > 0 and not ev("() => gwSchienen.netz().warn.some(w => w.hart)"), [plan()['s'], warn()]); bild('verlauf-' + v)
    # Vorschläge zwischen allen Bahnhöfen des Spielstands, jeder Verlauf
    paare = ev("""() => { const B = dash.data('mappoints').data.filter(p => p.cat === 'station'), sel = document.querySelector('.gw-gl select[aria-label="Verlauf der Strecken"]'), bad = []; let n = 0;
      for (const v of ['frei', 'schiene']) for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) {
        if (Math.hypot(B[i].x - B[j].x, B[i].y - B[j].y) < 900) continue;
        gwSchienen.setzen({k: [B[i], B[j]].map((b, q) => ({id: 'p' + q, x: b.x, y: b.y, z: b.z, typ: 'schleife', name: b.label})), s: []});
        const s = document.querySelector('.gw-gl select[aria-label="Verlauf der Strecken"]'); s.value = v; s.dispatchEvent(new Event('change'));
        document.querySelector('.gw-gl-karte[data-key=zwei]').click(); n++;
        gwSchienen.netz().warn.filter(w => w.hart).forEach(w => bad.push(v + ' ' + w.t)); }
      return {n, bad}; }""")
    check(f"Umwege zwischen {paare['n']} echten Bahnhofspaaren ohne Problem", not paare['bad'], paare['bad'][:6])
    ev("() => gwSchienen.setzen({name: 'Bild', k: [{id: 'a', x: 0, y: 0, typ: 'schleife', name: 'Halt'}, {id: 'b', x: 2500, y: 0, typ: 'wende'}], s: [{id: 's', a: 'a', b: 'b', art: 'zwei'}]})")
    pan.locator('.gw-gl-zu').click()
    check('Schließen: Karte wie vorher', not pan.is_visible() and ev("() => !gwSchienen.offen()"))
    pg.set_viewport_size({'width': 390, 'height': 844}); pg.wait_for_timeout(400); pg.click('.gw-gl-knopf'); pg.wait_for_timeout(400)
    check('schmales Fenster ohne seitliches Scrollen', ev("() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('.gw-gl').scrollWidth <= document.querySelector('.gw-gl').clientWidth")); bild('schmal')
    check('keine JS-Fehler', not errs, errs)
    b.close()
print(json.dumps({'fails': fails}, ensure_ascii=False)); sys.exit(1 if fails else 0)
