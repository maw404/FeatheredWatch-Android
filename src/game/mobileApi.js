// Мобильный онлайн-транспорт через WebSocket-релей (MQTT 3.1.1 over WSS), совместимый с window.steamAPI.
// Не требует PeerJS, WebRTC/STUN и VPN — работает по обычному HTTPS/WSS на мобильной сети и Wi-Fi.
;(function () {
  const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const TAG = 'fw-ws-160'
  const TOPIC_ROOT = 'fw16/r/'
  const DEFAULT_RELAYS = [
    { name: 'EMQX', url: 'wss://broker.emqx.io:8084/mqtt' },
    { name: 'HiveMQ', url: 'wss://broker.hivemq.com:8884/mqtt' },
    { name: 'Mosquitto', url: 'wss://test.mosquitto.org:8081/mqtt' },
  ]

  const encoder = new TextEncoder()
  const decoder = new TextDecoder()

  function getRelays() {
    try {
      const custom = localStorage.getItem('fw-relay')
      if (custom && /^wss?:\/\//i.test(custom.trim())) {
        return [{ name: 'Custom', url: custom.trim() }, ...DEFAULT_RELAYS]
      }
    } catch {}
    return DEFAULT_RELAYS
  }

  // Фолбэк для старых Android WebView без crypto.randomUUID
  if (globalThis.crypto && !globalThis.crypto.randomUUID) {
    globalThis.crypto.randomUUID = () =>
      '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) =>
        (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16),
      )
  }

  function randomId(len = 12) {
    const bytes = new Uint8Array(len)
    if (globalThis.crypto?.getRandomValues) crypto.getRandomValues(bytes)
    else for (let i = 0; i < len; i++) bytes[i] = Math.floor(Math.random() * 256)
    let out = ''
    for (let i = 0; i < len; i++) out += ALPHABET[bytes[i] % ALPHABET.length]
    return out
  }

  function defaultNick() {
    let nick = localStorage.getItem('fw-nick')
    if (!nick) {
      nick = 'Пилот-' + Math.floor(1000 + Math.random() * 9000)
      localStorage.setItem('fw-nick', nick)
    }
    return nick
  }

  // Первый символ 6-значного кода кодирует индекс выбранного релея,
  // чтобы гость сразу подключался к тому же серверу, что и хост.
  function makeCodeForRelay(relayIdx, relayCount) {
    const validFirst = []
    for (let i = 0; i < ALPHABET.length; i++) {
      if (i % relayCount === relayIdx) validFirst.push(ALPHABET[i])
    }
    let s = validFirst[Math.floor(Math.random() * validFirst.length)]
    for (let i = 1; i < 6; i++) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)]
    return s
  }

  function relayIndexForCode(raw, relayCount) {
    const idx = ALPHABET.indexOf(raw[0])
    return idx >= 0 ? idx % relayCount : 0
  }

  function formatCode(raw) {
    return raw.slice(0, 3) + '-' + raw.slice(3, 6)
  }

  function parseCode(input) {
    const s = String(input || '')
      .replace(/[\s-]/g, '')
      .toUpperCase()
    if (!/^[A-Z2-9]{6}$/.test(s)) {
      throw Error('Нужен 6-значный код (например, K7M-9P2).')
    }
    return s
  }

  // === Минимальный клиент MQTT 3.1.1 поверх WebSocket ===
  function encodeRemainingLength(len) {
    const out = []
    do {
      let b = len % 128
      len = Math.floor(len / 128)
      if (len > 0) b |= 0x80
      out.push(b)
    } while (len > 0)
    return out
  }

  function encodeUtf8String(str) {
    const bytes = encoder.encode(str)
    const out = new Uint8Array(2 + bytes.length)
    out[0] = (bytes.length >> 8) & 0xff
    out[1] = bytes.length & 0xff
    out.set(bytes, 2)
    return out
  }

  function concatBytes(...parts) {
    let total = 0
    for (const p of parts) total += p.length
    const out = new Uint8Array(total)
    let off = 0
    for (const p of parts) {
      out.set(p, off)
      off += p.length
    }
    return out
  }

  function buildPacket(fixedHeaderByte, payload) {
    const rem = new Uint8Array(encodeRemainingLength(payload.length))
    const out = new Uint8Array(1 + rem.length + payload.length)
    out[0] = fixedHeaderByte
    out.set(rem, 1)
    out.set(payload, 1 + rem.length)
    return out
  }

  function buildConnect(clientId) {
    // MQTT 3.1.1 (level 4), Clean Session (0x02), KeepAlive = 40s (0x0028)
    const vh = new Uint8Array([0x00, 0x04, 0x4d, 0x51, 0x54, 0x54, 0x04, 0x02, 0x00, 0x28])
    return buildPacket(0x10, concatBytes(vh, encodeUtf8String(clientId)))
  }

  function buildSubscribe(packetId, topic) {
    const vh = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff])
    const qos = new Uint8Array([0x00])
    return buildPacket(0x82, concatBytes(vh, encodeUtf8String(topic), qos))
  }

  function buildPublish(topic, text) {
    return buildPacket(0x30, concatBytes(encodeUtf8String(topic), encoder.encode(text)))
  }

  const PKT_PINGREQ = new Uint8Array([0xc0, 0x00])
  const PKT_DISCONNECT = new Uint8Array([0xe0, 0x00])

  function connectRelay(relay, inTopic, onMessage, onDrop, timeoutMs = 5500) {
    return new Promise((resolve, reject) => {
      let ws
      try {
        ws = new WebSocket(relay.url, 'mqtt')
      } catch (err) {
        return reject(err)
      }
      ws.binaryType = 'arraybuffer'

      let settled = false
      let closed = false
      let pingTimer = null
      let rxBuf = new Uint8Array(0)
      const clientId = 'fw_' + randomId(12)

      const client = {
        relay,
        open: false,
        publish(topic, obj) {
          if (!this.open || ws.readyState !== WebSocket.OPEN) return false
          try {
            ws.send(buildPublish(topic, JSON.stringify(obj)))
            return true
          } catch {
            return false
          }
        },
        close() {
          if (closed) return
          closed = true
          this.open = false
          clearTimeout(timer)
          clearInterval(pingTimer)
          pingTimer = null
          try {
            if (ws.readyState === WebSocket.OPEN) ws.send(PKT_DISCONNECT)
          } catch {}
          try {
            ws.close()
          } catch {}
        },
      }

      const fail = (err) => {
        if (settled) return
        settled = true
        client.close()
        reject(err instanceof Error ? err : new Error(String(err)))
      }

      const timer = setTimeout(() => fail(new Error('Таймаут подключения к ' + relay.name)), timeoutMs)

      ws.onopen = () => {
        if (closed) return
        try {
          ws.send(buildConnect(clientId))
        } catch (err) {
          fail(err)
        }
      }

      ws.onmessage = (ev) => {
        if (closed || !(ev.data instanceof ArrayBuffer)) return
        const chunk = new Uint8Array(ev.data)
        rxBuf = rxBuf.length ? concatBytes(rxBuf, chunk) : chunk

        while (rxBuf.length >= 2) {
          let mult = 1
          let rem = 0
          let pos = 1
          let complete = false
          while (pos < rxBuf.length && pos <= 4) {
            const b = rxBuf[pos++]
            rem += (b & 0x7f) * mult
            if ((b & 0x80) === 0) {
              complete = true
              break
            }
            mult *= 128
          }
          if (!complete || rxBuf.length < pos + rem) break

          const first = rxBuf[0]
          const body = rxBuf.subarray(pos, pos + rem)
          rxBuf = rxBuf.slice(pos + rem)
          const type = first >> 4

          if (type === 2) {
            // CONNACK
            if (body.length >= 2 && body[1] === 0) {
              try {
                ws.send(buildSubscribe(1, inTopic))
              } catch (err) {
                fail(err)
              }
            } else {
              fail(new Error('Сервер ' + relay.name + ' отклонил подключение'))
            }
          } else if (type === 9) {
            // SUBACK
            if (!settled) {
              settled = true
              clearTimeout(timer)
              client.open = true
              pingTimer = setInterval(() => {
                if (client.open && ws.readyState === WebSocket.OPEN) {
                  try {
                    ws.send(PKT_PINGREQ)
                  } catch {}
                }
              }, 15000)
              resolve(client)
            }
          } else if (type === 3) {
            // PUBLISH
            const qos = (first >> 1) & 0x03
            if (body.length < 2) continue
            const tLen = (body[0] << 8) | body[1]
            const offset = 2 + tLen + (qos > 0 ? 2 : 0)
            if (offset > body.length) continue
            try {
              const payload = JSON.parse(decoder.decode(body.subarray(offset)))
              onMessage(payload)
            } catch {}
          }
        }
      }

      ws.onerror = () => {
        if (!settled) fail(new Error('Ошибка сети ' + relay.name))
      }

      ws.onclose = () => {
        const wasOpen = client.open
        client.open = false
        clearTimeout(timer)
        clearInterval(pingTimer)
        pingTimer = null
        if (!settled) {
          fail(new Error('Сервер ' + relay.name + ' закрыл соединение'))
        } else if (!closed && wasOpen) {
          closed = true
          onDrop?.()
        }
      }
    })
  }

  // === Состояние комнаты и контракт window.steamAPI ===
  const listeners = new Set()
  let activeClient = null
  let activeRelayName = ''
  let roomCode = null
  let outTopic = null
  let myId = null
  let peerId = null
  let epoch = 0
  let idleTimer = null
  let hbTimer = null
  let joinTimer = null
  let lastSeen = 0
  let readyForPackets = false
  let pendingPackets = []
  let nickname = defaultNick()
  let isHomeCheck = null

  function emit(key, data) {
    for (const fn of listeners) fn(key, data)
  }

  function cleanup(reason) {
    epoch++
    clearInterval(idleTimer)
    clearInterval(hbTimer)
    clearInterval(joinTimer)
    idleTimer = null
    hbTimer = null
    joinTimer = null
    readyForPackets = false
    pendingPackets = []
    if (activeClient && activeClient.open && peerId && outTopic && roomCode) {
      activeClient.publish(outTopic, { v: TAG, room: roomCode, sys: 'BYE', id: myId })
    }
    try {
      activeClient?.close()
    } catch {}
    activeClient = null
    activeRelayName = ''
    roomCode = null
    outTopic = null
    myId = null
    peerId = null
    if (reason) emit('depart', reason)
  }

  function flushPending(gen) {
    if (gen !== epoch) return
    readyForPackets = true
    emit('member', true)
    const list = pendingPackets.splice(0)
    for (const m of list) {
      if (gen === epoch) emit('packet', m)
    }
  }

  function startSessionTimers(gen) {
    clearInterval(idleTimer)
    clearInterval(hbTimer)
    lastSeen = Date.now()
    hbTimer = setInterval(() => {
      if (gen !== epoch || !activeClient?.open || !peerId) return
      activeClient.publish(outTopic, { v: TAG, room: roomCode, sys: 'HB', id: myId })
    }, 4000)
    idleTimer = setInterval(() => {
      if (gen !== epoch) return
      if (Date.now() - lastSeen > 22000) cleanup('Нет ответа от соперника. Соединение закрыто.')
    }, 2000)
  }

  // Аппаратная кнопка «Назад» на Android через Capacitor App plugin
  const capApp = globalThis.Capacitor?.Plugins?.App
  if (capApp?.addListener) {
    capApp.addListener('backButton', () => {
      if (isHomeCheck && isHomeCheck()) {
        capApp.exitApp?.()
      } else {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }))
      }
    })
  }

  window.steamAPI = {
    isMobile: true,
    serverName() {
      return activeRelayName
    },
    bindBack(fn) {
      isHomeCheck = fn
    },
    async status() {
      const ok = typeof WebSocket === 'function'
      return {
        online: ok,
        name: nickname,
        lane: false,
        error: ok ? '' : 'WebSocket не поддерживается на этом устройстве.',
      }
    },
    setName(name) {
      const clean = String(name || '')
        .replace(/[\x00-\x1f]/g, '')
        .trim()
        .slice(0, 24)
      nickname = clean || defaultNick()
      localStorage.setItem('fw-nick', nickname)
      return nickname
    },
    async copy() {
      if (!roomCode) return false
      try {
        await navigator.clipboard.writeText(roomCode)
        return true
      } catch {
        try {
          const ta = document.createElement('textarea')
          ta.value = roomCode
          ta.style.position = 'fixed'
          ta.style.opacity = '0'
          document.body.appendChild(ta)
          ta.focus()
          ta.select()
          const ok = document.execCommand('copy')
          ta.remove()
          return ok
        } catch {
          return false
        }
      }
    },
    async create() {
      cleanup()
      const gen = ++epoch
      const relays = getRelays()
      const selfId = randomId(10)
      let lastError = 'Серверы комнат не ответили.'

      for (let i = 0; i < relays.length; i++) {
        if (gen !== epoch) return { error: 'Создание комнаты отменено.' }
        const raw = makeCodeForRelay(i, relays.length)
        const formatted = formatCode(raw)
        const inT = TOPIC_ROOT + raw + '/h'
        const outT = TOPIC_ROOT + raw + '/g'

        const onMessage = (pkt) => {
          if (gen !== epoch || !pkt || pkt.v !== TAG || pkt.room !== formatted) return
          if (pkt.sys === 'JOIN' && pkt.id) {
            if (!peerId || peerId === pkt.id) {
              const isNew = !peerId
              peerId = pkt.id
              lastSeen = Date.now()
              activeClient?.publish(outT, {
                v: TAG,
                room: formatted,
                sys: 'ACCEPT',
                id: selfId,
                to: pkt.id,
              })
              if (isNew) {
                startSessionTimers(gen)
                setTimeout(() => flushPending(gen), 60)
              }
            } else {
              activeClient?.publish(outT, {
                v: TAG,
                room: formatted,
                sys: 'FULL',
                id: selfId,
                to: pkt.id,
              })
            }
            return
          }
          if (!peerId || pkt.id !== peerId) return
          lastSeen = Date.now()
          if (pkt.sys === 'HB') return
          if (pkt.sys === 'BYE') return cleanup('Соперник покинул комнату.')
          if (pkt.m) {
            if (!readyForPackets) pendingPackets.push(pkt.m)
            else emit('packet', pkt.m)
          }
        }

        const onDrop = () => {
          if (gen === epoch) cleanup('Потеряна связь с сервером комнат.')
        }

        try {
          const client = await connectRelay(relays[i], inT, onMessage, onDrop, 5500)
          if (gen !== epoch) {
            client.close()
            return { error: 'Создание комнаты отменено.' }
          }
          activeClient = client
          activeRelayName = relays[i].name
          roomCode = formatted
          outTopic = outT
          myId = selfId
          return { host: true, code: formatted }
        } catch (err) {
          lastError = err?.message || lastError
        }
      }

      if (gen === epoch) cleanup()
      return {
        error: 'Не удалось подключиться к серверу комнат (' + lastError + '). Проверь интернет.',
      }
    },
    async join(input) {
      cleanup()
      let raw
      try {
        raw = parseCode(input)
      } catch (e) {
        return { error: e.message }
      }
      const gen = ++epoch
      const relays = getRelays()
      const relayIdx = relayIndexForCode(raw, relays.length)
      const relay = relays[relayIdx]
      const formatted = formatCode(raw)
      const selfId = randomId(10)
      const inT = TOPIC_ROOT + raw + '/g'
      const outT = TOPIC_ROOT + raw + '/h'

      return new Promise(async (resolve) => {
        let settled = false
        const done = (res) => {
          if (settled) return
          settled = true
          clearTimeout(timeout)
          clearInterval(joinTimer)
          joinTimer = null
          resolve(res)
        }

        const timeout = setTimeout(() => {
          if (gen === epoch) cleanup()
          done({ error: 'Комната не найдена или хост не отвечает. Проверь код.' })
        }, 11000)

        const onMessage = (pkt) => {
          if (gen !== epoch || !pkt || pkt.v !== TAG || pkt.room !== formatted) return
          if (!settled) {
            if (pkt.sys === 'ACCEPT' && pkt.to === selfId && pkt.id) {
              peerId = pkt.id
              roomCode = formatted
              startSessionTimers(gen)
              done({ host: false, code: formatted })
              setTimeout(() => flushPending(gen), 80)
              return
            }
            if (pkt.sys === 'FULL' && pkt.to === selfId) {
              cleanup()
              done({ error: 'В этой комнате уже два игрока.' })
              return
            }
          }
          if (!peerId || pkt.id !== peerId) return
          lastSeen = Date.now()
          if (pkt.sys === 'HB') return
          if (pkt.sys === 'BYE') return cleanup('Хост закрыл комнату.')
          if (pkt.m) {
            if (!readyForPackets) pendingPackets.push(pkt.m)
            else emit('packet', pkt.m)
          }
        }

        const onDrop = () => {
          if (!settled) {
            cleanup()
            done({ error: 'Потеряна связь с сервером комнат.' })
          } else if (gen === epoch) {
            cleanup('Потеряна связь с сервером комнат.')
          }
        }

        let client
        try {
          client = await connectRelay(relay, inT, onMessage, onDrop, 6000)
        } catch (err) {
          if (gen === epoch) cleanup()
          return done({
            error:
              'Не удалось подключиться к серверу комнат (' +
              (err?.message || 'нет сети') +
              '). Проверь интернет.',
          })
        }

        if (gen !== epoch) {
          client.close()
          return done({ error: 'Подключение отменено.' })
        }

        activeClient = client
        activeRelayName = relay.name
        outTopic = outT
        myId = selfId

        const sendJoin = () => {
          if (gen !== epoch || settled || !activeClient?.open) return
          activeClient.publish(outT, { v: TAG, room: formatted, sys: 'JOIN', id: selfId })
        }
        sendJoin()
        joinTimer = setInterval(sendJoin, 1100)
      })
    },
    leave() {
      cleanup()
    },
    send(message) {
      if (!activeClient?.open || !peerId || !outTopic || !roomCode) return
      const m = message.t === 'HELLO' ? { ...message, name: nickname, lane: false } : message
      const ok = activeClient.publish(outTopic, { v: TAG, room: roomCode, id: myId, m })
      if (!ok) cleanup('Ошибка отправки пакета.')
    },
    listen(cb) {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
  }
})()
