// Вид, здоровье, стойкость, радиус и удельная масса гарнизона.
export const miners = {
  lamp: ['Проходчик', 48, 0.94, 20, 0.00191, 'Каска отбивает падающие камни. Целься в бок.'],
  shell: ['Аметист', 69, 0.82, 24, 0.00232, 'Панцирь гасит первый удар. После трещины добей обломками.'],
  fusePig: ['Взрывник', 38, 1.14, 20, 0.00179, 'При гибели взрывается и зажигает соседние заряды.'],
  pip: ['Пылинка', 13, 1.65, 16, 0.00113, 'Лёгкая и прыгучая. Сбей с уступа.'],
  chief: ['Надсмотрщик', 89, 0.62, 28, 0.00315, 'Щит гасит боковые удары. Атакуй снизу или сверху.'],
  driver: ['Стрелочник', 43, 1.02, 20, 0.00205, 'При гибели разгоняет ближайшую вагонетку.'],
  titan: ['Камнелом', 124, 0.55, 32, 0.00467, 'При падении разбивает всё рядом с собой.'],
  regent: [
    'Гранёный царь',
    450,
    0.7,
    44,
    0.00636,
    'Три грани брони. За один выстрел теряет до 150 HP. Подкопайся под трон.',
  ],
}
export const rocks = {
  ore: ['Руда', 0.0041, 138, 'Крепкая порода. Пробивается киркой.'],
  gem: [
    'Аметистовая жила',
    0.00256,
    61,
    'В Гроте даёт один самоцвет при первом сильном ударе или разрушении.',
  ],
  mono: ['Монолит', 0.00624, 9999, 'Не разбить и не заморозить. Ныряй под стену или выбей опоры.'],
  prism: ['Пружинная грань', 0.0023, 210, 'Отражает снаряды и обломки.'],
  charge: ['Геодинамит', 0.0021, 23, 'Зажигает цепочку зарядов и дробит жилы.'],
  cart: ['Вагонетка', 0.0053, 530, 'Толкни или разбей стопор рядом. Катится по рельсам.'],
  stop: ['Стопор', 0.00187, 23, 'При разрушении запускает вагонетку в свою сторону.'],
  fang: ['Сталактит', 0.0036, 115, 'Висит на перекрытии. При толчке падает остриём вниз.'],
}
export const tunnels = [
  ['Звонкая порода', 'kmkb', 'Включи кирку до столкновения с рудой.'],
  ['Под стеной', 'mmkk', 'Щелчок до стены — нырнуть. Ещё один под целью — вынырнуть.'],
  ['Грузовой путь', 'kkhm', 'Толкни вагонетку или разбей янтарный стопор перед ней.'],
  ['Встречные штреки', 'mkkmb', 'Рогатка посередине. Проверь оба тоннеля.'],
  ['Каменные клыки', 'ukbkm', 'Удар по балке сбрасывает сталактиты на заряды.'],
  ['Лестница эха', 'khmkbm', 'Пружинные грани подбросят птицу. Целься в уступы.'],
  ['Две станции', 'kmkmhb', 'Разгони составы в противоположных направлениях.'],
  ['Огненная жила', 'kbkmmb', 'Геодинамит под настилом образует цепь.'],
  ['Чёрные врата', 'mkmhkbm', 'Поднырни под кольцо монолитов. Киркух расчистит второй путь.'],
  ['Трон трёх граней', 'kmmbkmhm', 'Гранёный царь теряет до 150 HP за ход. Бей под трон несколько раз.'],
]
export function mineLevel(n, layout, Y) {
  const [name, order, hint] = tunnels[n],
    twoSided = [3, 6, 8].includes(n),
    width = twoSided ? 2480 : n === 9 ? 2280 : 2050
  const a = layout(width, [{ x: twoSided ? width / 2 : 196, y: 526 }])
  const { items, box, floor } = a
  function guard(x, z, k) {
    const r = miners[k][3]
    items.push({ k, r, x, y: Y - z - r, team: 1 })
  }
  function room(x, z, k, p, cap = 'ore', h = 92, w = 180) {
    if (p) guard(x, z, p)
    return floor(x, z, k, cap, w, h, 22)
  }
  function roof(x, z, w = 144) {
    items.push({ k: 'gem', triangle: true, w, h: 60, x, y: Y - z - 20 })
  }
  function load(x, z = 0) {
    box('charge', x, z, 44, 48)
  }
  function rail(x, d = 1) {
    box('cart', x, 0, 96, 60)
    box('stop', x + d * 65, 0, 24, 46)
  }
  function wall(x, h = 260) {
    box('mono', x, 0, 66, h)
  }
  function spikes(x, z) {
    items.push({ k: 'fang', x, y: Y - z + 22, w: 32, h: 66, hanging: true })
  }
  let z
  switch (n) {
    case 0:
      for (let i = 0; i < 3; i++) box(i === 1 ? 'ore' : 'gem', 868 + i * 54, 0, 48, 90 + 38 * i)
      z = room(1170, 0, 'ore', 'lamp', 'gem', 90, 210)
      roof(1170, z)
      guard(1440, 0, 'pip')
      load(1340)
      break
    case 1:
      wall(880, 336)
      z = room(1090, 0, 'stone', 'chief', 'mono', 105, 240)
      guard(1090, z, 'pip')
      load(1142)
      wall(1280, 190)
      roof(1520, room(1520, 0, 'gem', 'shell'))
      break
    case 2:
      rail(800)
      guard(1080, 0, 'driver')
      load(1160)
      for (const x of [1330, 1520])
        guard(x, room(x, 0, 'gem', x === 1330 ? 'pip' : 'lamp', 'fir', 86), 'pip')
      break
    case 3:
      wall(650, 224)
      guard(366, 0, 'titan')
      load(514)
      roof(366, room(366, 0, 'gem', null, 'stone', 94))
      z = room(2040, 0, 'ore', 'fusePig', 'gem', 120, 210)
      roof(2040, room(2040, z, 'gem', 'lamp', 'fir', 76, 152))
      break
    case 4:
      for (const x of [1020, 1360, 1700]) {
        z = room(x, 0, x === 1360 ? 'ore' : 'gem', null, 'stone', 176, 320)
        spikes(x, 176)
        load(x)
        guard(x - 85, 0, 'pip')
        guard(x + 85, 0, x === 1360 ? 'chief' : 'lamp')
        if (x === 1360) roof(x, z)
      }
      break
    case 5:
      box('prism', 735, 0, 158, 30)
      for (let i = 0; i < 4; i++) {
        const x = 970 + i * 232
        z = room(
          x,
          0,
          i % 2 ? 'gem' : 'ore',
          i === 2 ? 'fusePig' : null,
          i % 2 ? 'ore' : 'prism',
          72 + 72 * i,
        )
        guard(x, z, ['pip', 'lamp', 'shell', 'chief'][i])
        if (i === 3) spikes(x, 288)
      }
      break
    case 6:
      for (const d of [-1, 1]) {
        rail(1240 + d * 427, d)
        guard(1240 + d * 644, 0, 'driver')
        const x = 1240 + d * 896
        z = room(x, 0, 'gem', d > 0 ? 'titan' : 'shell', 'stone', 100, 232)
        if (d < 0) roof(x, z)
        else guard(x, z, 'fusePig')
      }
      break
    case 7:
      for (let i = 0; i < 5; i++) {
        const x = 902 + 176 * i
        load(x)
        box('gem', x + 57, 0, 40, 114)
        box('ore', x - 57, 0, 40, 114)
        box('stone', x, 114, 172, 26)
        guard(x, 140, ['lamp', 'pip', 'titan', 'pip', 'shell'][i])
      }
      break
    case 8:
      for (const d of [-1, 1]) {
        wall(1240 + d * 542, 306)
        const x = 1240 + d * 812
        z = room(x, 0, 'ore', 'chief', 'mono', 96, 284)
        load(x + 75 * d)
        z = room(x, z, 'gem', d > 0 ? 'shell' : 'fusePig', 'fir')
        roof(x, z)
      }
      break
    case 9:
      rail(644)
      wall(911, 192)
      z = room(1060, 0, 'ore', 'fusePig', 'gem', 100)
      guard(1060, z, 'shell')
      for (const x of [1260, 1830]) {
        z = room(x, 0, 'gem', 'lamp', 'ore', 156, 170)
        spikes(x, 156)
        roof(x, room(x, z, 'stone', 'chief', 'fir', 86, 152))
      }
      z = room(1545, 0, 'mono', 'regent', 'ore', 148, 326)
      load(1440)
      load(1650)
      z = room(1545, z, 'stone', 'titan', 'mono', 110, 260)
      roof(1545, room(1545, z, 'gem', 'pip', 'ore', 90, 180))
      wall(2010, 134)
      break
  }
  return {
    ...a,
    name,
    hint,
    twoSided,
    theme: 'grotto',
    boss: n === 9,
    ammo: [...order].map((c) => ({ k: 'pick', m: 'mole', b: 'black', u: 'blue', h: 'heavy' })[c]),
  }
}
