// Eigene, schlichte Piktogramme für Waren und Maschinen (selbst gezeichnet, keine Spielgrafiken).
// 24×24, Linien 1,75 px, eine Farbe (currentColor); Füllung nur als blasse Fläche. SVG wird per DOM gebaut (CSP).
// window.gwSym = {has(id), el(id, size), ids(), name(id)}
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  // Formen: 'p d' Linie, 'f d' blasse Fläche mit Linie, 's d' voll; 'c x y r' / 'fc' / 'sc' Kreis; 'r x y w h' / 'fr' / 'sr' Rechteck; 'e x y rx ry rot' Ellipse (Linie)
  const SH = {
    miner: ['p M5 20L15 10', 'f M8 6Q15 2 21 9L18 12Q15 8 11 8Z'],
    pump: ['fr 5 12 14 8', 'p M12 12V4', 'p M9 7l3-3 3 3', 'p M8 16h8'],
    derrick: ['p M12 3L6 20', 'p M12 3l6 17', 'p M8.5 13h7', 'p M5 20h14', 'sc 12 3 1.5'],
    smelter: ['fr 4 10 16 10', 'p M8 10V4h4v6', 's M12 18.5c-2 0-3-1.5-3-3 0-1.5 1.5-2.5 1.5-4 1.5 1 3.5 2.5 3.5 4.5 0 1.5-1 2.5-2 2.5Z'],
    foundry: ['f M5 8h14l-2 12H7Z', 'p M3 8h18', 'sc 10 14 1.3', 'sc 14 15 1.3', 'p M12 3v2'],
    constr: ['fr 4 6 16 12', 'p M8 12h7', 'p M12.5 9l3 3-3 3'],
    assem: ['p M2.5 8.5H7', 'p M2.5 15.5H7', 'fr 7 5 8 14', 'p M15 12h5', 'p M18 9.5l2.5 2.5-2.5 2.5'],
    manuf: ['p M2.5 6.5H6.5', 'p M2.5 12H6.5', 'p M2.5 17.5H6.5', 'fr 6.5 4 9 16', 'p M15.5 12h4.5', 'p M18 9.5l2.5 2.5-2.5 2.5'],
    refin: ['fr 7 3 10 18', 'p M7 9h10', 'p M7 15h10', 'p M17 6h3.5', 'p M3.5 18H7'],
    blend: ['f M7 4h10l-1.5 15a2 2 0 0 1-2 1.8h-3a2 2 0 0 1-2-1.8Z', 'p M5.5 4h13', 'p M9 12c2-2.2 4 2.2 6 0'],
    pack: ['f M4 9h16v11H4Z', 'p M4 9l3-5h10l3 5', 'p M12 9v5'],
    accel: ['c 12 12 8.5', 'sc 12 12 2.5', 'p M12 3.5V7', 'p M12 17v3.5', 'p M3.5 12H7', 'p M17 12h3.5'],
    conv: ['p M5 10a7 7 0 0 1 12.5-3', 'p M17.5 3v4h-4', 'p M19 14a7 7 0 0 1-12.5 3', 'p M6.5 21v-4h4'],
    qenc: ['f M12 3l7.5 4.5v9L12 21l-7.5-4.5v-9Z', 'sc 12 12 2.3', 'p M12 3v4.5', 'p M4.5 16.5L8.5 14', 'p M19.5 16.5L15.5 14'],
    biomass: ['f M5 19C5 10 10 5 19 5c0 9-5 14-14 14Z', 'p M5 19L13 11'],
    coalgen: ['f M6 18l-2-6 5-7 7 1 4 6-3 6Z', 'p M9 5l3 6 7 1', 'p M12 11l-3 7'],
    fuelgen: ['f M12 3C9 8 6 11 6 15a6 6 0 0 0 12 0c0-4-3-7-6-12Z', 'p M12.5 11l-3 4.5h4l-2 3.5'],
    nuclear: ['sc 12 12 2', 'e 12 12 9 3.8 0', 'e 12 12 9 3.8 60', 'e 12 12 9 3.8 120'],
    geo: ['f M3 20l6-11h6l6 11Z', 'p M10.5 5.5c-1-1.2 1-2 0-3.5', 'p M13.5 5.5c-1-1.2 1-2 0-3.5', 'p M9 14h6'],
    ore: ['f M4 16l2.5-7.5 5.5-4 6.5 3 2 7.5-5.5 4.5Z', 'p M6.5 8.5l5.5 3 6.5-3', 'p M12 11.5V20'],
    coal: ['f M5 17l-1-6 5-6 7 1 4 5-3 6Z', 'p M9 5l2 6 8-1', 'p M11 11l-2 6'],
    crystal: ['f M12 3l5 5v8l-5 5-5-5V8Z', 'p M7 8h10', 'p M12 3v18'],
    ingot: ['f M3 18l3-8h12l3 8Z', 'p M6 10l-1 4h14l-1-4'],
    plate: ['f M3 14l9-5 9 5-9 5Z', 'p M3 14v3l9 5 9-5v-3'],
    rplate: ['f M3 14l9-5 9 5-9 5Z', 'p M3 14v3l9 5 9-5v-3', 'sc 9 14 1', 'sc 15 14 1', 'sc 12 16 1'],
    rod: ['f M4 18L18 4l2 2L6 20Z'],
    screw: ['s M7 3h10v3H7Z', 'fr 10 6 4 14', 'p M10 10h4', 'p M10 13h4', 'p M10 16h4'],
    wire: ['p M3 15c3-9 5-9 6 0s3 9 6 0 4-8 6-3'],
    cable: ['p M3 8c6 0 9 8 18 8', 'p M3 12c6 0 9 8 18 8', 'sr 2 6 3 7', 'sr 19 11 3 8'],
    concrete: ['fr 4 6 16 13', 'p M4 11h16', 'sc 9 15 1', 'sc 14 14.5 1', 'sc 16.5 9 .9'],
    beam: ['s M4 4h16v3h-6.5v10H20v3H4v-3h6.5V7H4Z'],
    ebeam: ['fr 3 3 18 18', 's M7 7h10v2h-4v6h4v2H7v-2h4V9H7Z'],
    pipe: ['f M3 8h18v8H3Z', 'p M9 8v8', 'p M15 8v8', 'p M3 8a2 4 0 0 0 0 8'],
    rotor: ['fc 12 12 3', 'p M12 9V3.5', 'p M14.6 13.5l4.8 2.8', 'p M9.4 13.5l-4.8 2.8', 'c 12 12 9'],
    stator: ['c 12 12 8.5', 'c 12 12 3.2', 'p M12 3.5v5.3', 'p M12 15.2v5.3', 'p M3.5 12h5.3', 'p M15.2 12h5.3'],
    motor: ['fr 3 6 12 12', 'p M6.5 6v12', 'p M10 6v12', 'p M15 12h6', 'p M3 9H1.5', 'p M3 15H1.5'],
    computer: ['fr 3 4 18 12', 'p M9 20h6', 'p M12 16v4', 'p M7 8.5l2 2-2 2', 'p M12 12.5h4'],
    supercomp: ['fr 3 3 18 7', 'fr 3 13 18 7', 'sc 7 6.5 1', 'sc 7 16.5 1', 'p M11 6.5h7', 'p M11 16.5h7'],
    pellets: ['fc 8 15 4', 'fc 16 15 4', 'fc 12 8 4'],
    tire: ['c 12 12 8.5', 'c 12 12 3.5', 'p M12 3.5v2', 'p M12 18.5v2', 'p M3.5 12h2', 'p M18.5 12h2'],
    drop: ['f M12 3C9 8 6 11 6 15a6 6 0 0 0 12 0c0-4-3-7-6-12Z'],
    oil: ['f M12 3C9 8 6 11 6 15a6 6 0 0 0 12 0c0-4-3-7-6-12Z', 'p M9 15c1.5-1.8 4.5 1.8 6 0'],
    heavyoil: ['f M12 3C9 8 6 11 6 15a6 6 0 0 0 12 0c0-4-3-7-6-12Z', 'sc 12 15 2'],
    canister: ['f M7 8h10v12H7Z', 'p M7 8l3-4h4l3 4', 'p M10 12h4'],
    tcanister: ['f M7 8h10v12H7Z', 'p M7 8l3-4h4l3 4', 'p M12.7 10.5l-2.4 3.5h3.4l-2.4 3.5'],
    board: ['fr 3 5 18 14', 'p M7 9h4v4h5', 'p M7 15h3', 'p M14 15h3', 'sc 7 9 1', 'sc 16 13 1'],
    mframe: ['fr 4 4 16 16', 'p M4 4l16 16', 'p M20 4L4 20'],
    hframe: ['fr 3 3 18 18', 'fr 8 8 8 8', 'p M3 3l5 5', 'p M21 3l-5 5', 'p M3 21l5-5', 'p M21 21l-5-5'],
    battery: ['fr 6 6 12 15', 'p M10 3h4v3', 'p M12.5 10l-2.5 4h4l-2.5 4'],
    leaf: ['f M5 19C5 10 10 5 19 5c0 9-5 14-14 14Z', 'p M5 19L13 11']
  };
  const MACH = {
    Desc_MinerMk1_C: ['miner', 'Miner'], Desc_MinerMk2_C: ['miner', 'Miner Mk.2'], Desc_MinerMk3_C: ['miner', 'Miner Mk.3'],
    Desc_WaterPump_C: ['pump', 'Water Extractor'], Desc_OilPump_C: ['derrick', 'Oil Extractor'],
    Desc_SmelterMk1_C: ['smelter', 'Smelter'], Desc_FoundryMk1_C: ['foundry', 'Foundry'], Desc_ConstructorMk1_C: ['constr', 'Constructor'],
    Desc_AssemblerMk1_C: ['assem', 'Assembler'], Desc_ManufacturerMk1_C: ['manuf', 'Manufacturer'], Desc_OilRefinery_C: ['refin', 'Refinery'],
    Desc_Blender_C: ['blend', 'Blender'], Desc_Packager_C: ['pack', 'Packager'], Desc_HadronCollider_C: ['accel', 'Particle Accelerator'],
    Desc_Converter_C: ['conv', 'Converter'], Desc_QuantumEncoder_C: ['qenc', 'Quantum Encoder'],
    Desc_GeneratorBiomass_C: ['biomass', 'Biomass Burner'], Desc_GeneratorCoal_C: ['coalgen', 'Coal Generator'],
    Desc_GeneratorFuel_C: ['fuelgen', 'Fuel Generator'], Desc_GeneratorNuclear_C: ['nuclear', 'Nuclear Power Plant'],
    Desc_GeneratorGeoThermal_C: ['geo', 'Geothermal Generator']
  };
  const ITEM = {
    Desc_OreIron_C: ['ore', 'Iron Ore'], Desc_OreCopper_C: ['ore', 'Copper Ore'], Desc_OreGold_C: ['ore', 'Caterium Ore'],
    Desc_OreBauxite_C: ['ore', 'Bauxite'], Desc_OreUranium_C: ['ore', 'Uranium'], Desc_Stone_C: ['ore', 'Limestone'],
    Desc_Coal_C: ['coal', 'Coal'], Desc_RawQuartz_C: ['crystal', 'Raw Quartz'], Desc_QuartzCrystal_C: ['crystal', 'Quartz Crystal'],
    Desc_Sulfur_C: ['crystal', 'Sulfur'],
    Desc_IronIngot_C: ['ingot', 'Iron Ingot'], Desc_CopperIngot_C: ['ingot', 'Copper Ingot'], Desc_GoldIngot_C: ['ingot', 'Caterium Ingot'],
    Desc_SteelIngot_C: ['ingot', 'Steel Ingot'], Desc_AluminumIngot_C: ['ingot', 'Aluminum Ingot'],
    Desc_IronPlate_C: ['plate', 'Iron Plate'], Desc_CopperSheet_C: ['plate', 'Copper Sheet'], Desc_AluminumPlate_C: ['plate', 'Alclad Aluminum Sheet'],
    Desc_IronPlateReinforced_C: ['rplate', 'Reinforced Iron Plate'], Desc_IronRod_C: ['rod', 'Iron Rod'], Desc_IronScrew_C: ['screw', 'Screw'],
    Desc_Wire_C: ['wire', 'Wire'], Desc_HighSpeedWire_C: ['wire', 'Quickwire'], Desc_Cable_C: ['cable', 'Cable'],
    Desc_Cement_C: ['concrete', 'Concrete'], Desc_SteelPlate_C: ['beam', 'Steel Beam'], Desc_SteelPlateReinforced_C: ['ebeam', 'Encased Industrial Beam'],
    Desc_SteelPipe_C: ['pipe', 'Steel Pipe'], Desc_Rotor_C: ['rotor', 'Rotor'], Desc_Stator_C: ['stator', 'Stator'], Desc_Motor_C: ['motor', 'Motor'],
    Desc_Computer_C: ['computer', 'Computer'], Desc_ComputerSuper_C: ['supercomp', 'Supercomputer'],
    Desc_Plastic_C: ['pellets', 'Plastic'], Desc_PolymerResin_C: ['pellets', 'Polymer Resin'], Desc_Rubber_C: ['tire', 'Rubber'],
    Desc_Water_C: ['drop', 'Water'], Desc_LiquidOil_C: ['oil', 'Crude Oil'], Desc_HeavyOilResidue_C: ['heavyoil', 'Heavy Oil Residue'],
    Desc_LiquidFuel_C: ['canister', 'Fuel'], Desc_LiquidTurboFuel_C: ['tcanister', 'Turbofuel'], Desc_Fuel_C: ['canister', 'Packaged Fuel'],
    Desc_CircuitBoard_C: ['board', 'Circuit Board'], Desc_ModularFrame_C: ['mframe', 'Modular Frame'], Desc_ModularFrameHeavy_C: ['hframe', 'Heavy Modular Frame'],
    Desc_Battery_C: ['battery', 'Battery'], Desc_GenericBiomass_C: ['leaf', 'Biomass'], Desc_Leaves_C: ['leaf', 'Leaves']
  };
  const ALL = Object.assign({}, MACH, ITEM);
  const num = (a) => a.map(Number);
  const mkEl = (tag, attrs) => {
    const e = document.createElementNS(NS, tag);
    Object.keys(attrs).forEach((k) => e.setAttribute(k, attrs[k]));
    return e;
  };
  const shape = (spec) => {
    const i = spec.indexOf(' ');
    const t = spec.slice(0, i), rest = spec.slice(i + 1);
    const kind = t === 'f' || t === 's' ? t : t.length > 1 && 'fs'.indexOf(t[0]) >= 0 ? t[0] : 'p';
    const g = t === 'f' || t === 's' ? 'p' : kind === 'p' ? t : t.slice(1);
    const paint = kind === 'f' ? {fill: 'currentColor', 'fill-opacity': '.22'} : kind === 's' ? {fill: 'currentColor', stroke: 'none'} : {fill: 'none'};
    if (g === 'p') return mkEl('path', Object.assign({d: rest}, paint));
    const v = num(rest.split(' '));
    if (g === 'c') return mkEl('circle', Object.assign({cx: v[0], cy: v[1], r: v[2]}, paint));
    if (g === 'r') return mkEl('rect', Object.assign({x: v[0], y: v[1], width: v[2], height: v[3], rx: 1.5}, paint));
    if (g === 'e') return mkEl('ellipse', Object.assign({cx: v[0], cy: v[1], rx: v[2], ry: v[3], transform: 'rotate(' + v[4] + ' ' + v[0] + ' ' + v[1] + ')'}, paint));
    return null;
  };
  window.gwSym = {
    has: (id) => Object.prototype.hasOwnProperty.call(ALL, id),
    ids: () => Object.keys(ALL),
    name: (id) => (ALL[id] ? ALL[id][1] : ''),
    el(id, size) {
      const d = ALL[id];
      if (!d) return null;
      const s = mkEl('svg', {viewBox: '0 0 24 24', 'class': 'gw-sym', 'aria-hidden': 'true', focusable: 'false', fill: 'none', stroke: 'currentColor',
        'stroke-width': '1.75', 'stroke-linecap': 'round', 'stroke-linejoin': 'round'});
      if (size) { s.setAttribute('width', size); s.setAttribute('height', size); }
      SH[d[0]].forEach((x) => { const e = shape(x); if (e) s.append(e); });
      return s;
    }
  };
})();
