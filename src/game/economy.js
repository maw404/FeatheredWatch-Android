// Баланс и лучшие результаты записываются одним ключом, в том числе при переносе старого профиля.
export function profile(storage) {
  let data = {}
  try {
    data = { ...JSON.parse(storage.getItem('fw-stars')) }
  } catch {}
  const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0)
  let sum = 0
  for (let i = 0; i < 30; i++) {
    if (!data[i]) continue
    data[i] = { score: count(data[i].score), stars: Math.min(3, count(data[i].stars)) }
    sum += data[i].stars
  }
  const wallet = (data.wallet = {
    grain: data.wallet ? count(data.wallet.grain) : 3 * sum,
    gems: count(data.wallet?.gems),
  })
  function save() {
    try {
      storage.setItem('fw-stars', JSON.stringify(data))
      return true
    } catch {
      return false
    }
  }
  function transact(cost, reward) {
    if (wallet.gems < cost || wallet.grain < reward * 2) return false
    wallet.gems += reward - cost
    wallet.grain -= reward * 2
    if (save()) return true
    wallet.gems -= reward - cost
    wallet.grain += reward * 2
    return false
  }
  return {
    data,
    wallet,
    win(i, score, stars) {
      const old = data[i] || { stars: 0, score: 0 }
      const earned = Math.max(0, stars - old.stars) * 3
      wallet.grain += earned
      data[i] = { stars: Math.max(old.stars, stars), score: Math.max(old.score, score) }
      return save() ? earned : null
    },
    collect() {
      wallet.gems++
      return save()
    },
    buy: () => transact(3, 0),
    exchange: () => transact(0, 3),
  }
}
