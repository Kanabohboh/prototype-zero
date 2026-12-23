// スマホとPCをつなぐ通り道。どちらも「中継所」（MQTT over WebSocket）へ外向きにつなぐので、同じWi-Fiでなくてよく、ルーターの設定も要らない。
// 中継所は他人のサーバー。通すのはAES-256-GCMで暗号化したものだけで、鍵はQRで渡した秘密とECDHから両端で作る（中継所には渡らない）。
// 公開の中継所は無料の試験用で、動作の保証は無い。1つ止まっても続くように複数へ同時につなぐ。
// 自分の中継所を使う時は、ここの一覧と、index.html のCSP（connect-src）を書きかえる。
export const RELAYS = globalThis.__relays || ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://mqtt.eclipseprojects.io:443/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
const te = new TextEncoder(), td = new TextDecoder();
export const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
export const rand = n => crypto.getRandomValues(new Uint8Array(n));
export const rid = () => b64(rand(9));

/* ---- MQTT 3.1.1 のうち、使う分だけ ---- */
const str = s => { const b = te.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
const pack = (type, head, body = new Uint8Array(0)) => { let n = head.length + body.length; const len = []; do { let d = n & 127; n >>>= 7; if (n) d |= 128; len.push(d); } while (n); const o = new Uint8Array(1 + len.length + head.length + body.length); o[0] = type; o.set(len, 1); o.set(head, 1 + len.length); o.set(body, 1 + len.length + head.length); return o; };
class Relay {
  constructor(url, mesh) { this.url = url; this.mesh = mesh; this.up = false; this.fail = 0; this.heard = 0; this.open(); }
  open() {
    clearTimeout(this.timer); if (this.dead) return; let ws; const mine = () => this.ws === ws, lost = () => { if (!mine()) return; this.ws = null; clearTimeout(this.giveup); clearInterval(this.ping); if (this.up) { this.up = false; this.mesh.changed(); } this.fail++; if (!this.dead) this.timer = setTimeout(() => this.open(), Math.min(60000, 1000 * 2 ** Math.min(this.fail, 6)) * (.7 + Math.random() * .6)); };
    try { ws = this.ws = new WebSocket(this.url, 'mqtt'); } catch { this.ws = ws = {}; return lost(); }
    ws.binaryType = 'arraybuffer'; let buf = new Uint8Array(0); this.giveup = setTimeout(() => { if (!this.up && mine()) { try { ws.close(); } catch {} lost(); } }, 12000);
    ws.onopen = () => ws.send(pack(0x10, [...str('MQTT'), 4, 2, 0, 180, ...str('z' + rid().replace(/[-_]/g, '0'))]));
    ws.onclose = ws.onerror = lost;
    ws.onmessage = ({ data }) => { // 1つの受信に、いくつもの伝言や途中までの伝言が入ることがある
      if (!mine()) return; const x = new Uint8Array(data), all = new Uint8Array(buf.length + x.length); all.set(buf); all.set(x, buf.length); let p = 0;
      for (;;) {
        let n = 0, k = 0, q = p + 1, c = 128; while (c & 128 && q < all.length && k < 4) { c = all[q++]; n |= (c & 127) << 7 * k++; } if (q > all.length || c & 128 || q + n > all.length || p >= all.length) break;
        const type = all[p] >> 4, b = all.subarray(q, q + n); p = q + n; if (n > 1e6) return ws.close(); this.alive = Date.now();
        if (type === 2) { if (b[1]) return ws.close(); this.up = true; this.fail = 0; clearTimeout(this.giveup); this.sub([...this.mesh.topics.keys()]); this.ping = setInterval(() => { if (Date.now() - this.alive > 200000) return ws.close(); ws.send(new Uint8Array([0xc0, 0])); }, 50000); this.mesh.changed(); }
        else if (type === 3) { const tl = b[0] << 8 | b[1]; this.mesh.got(this, td.decode(b.subarray(2, 2 + tl)), b.slice(2 + tl)); }
      }
      buf = all.slice(p);
    };
  }
  sub(ts) { if (this.up && ts.length) this.ws.send(pack(0x82, [0, 1, ...ts.flatMap(t => [...str(t), 0])])); }
  unsub(t) { if (this.up) this.ws.send(pack(0xa2, [0, 2, ...str(t)])); }
  pub(t, b) { if (this.up && this.ws.readyState === 1) { this.ws.send(pack(0x30, str(t), b)); return true; } }
  kick() { const w = this.ws; this.ws = null; clearTimeout(this.giveup); clearInterval(this.ping); if (this.up) { this.up = false; this.mesh.changed(); } try { w?.close?.(); } catch {} this.fail = 0; this.open(); }
  close() { this.dead = true; clearTimeout(this.timer); clearTimeout(this.giveup); clearInterval(this.ping); try { this.ws?.close?.(); } catch {} this.ws = null; this.up = false; }
}
export class Mesh {
  constructor(urls = RELAYS, onChange = () => {}) { this.topics = new Map(); this.onChange = onChange; this.relays = urls.map(u => new Relay(u, this)); }
  get up() { return this.relays.filter(r => r.up).length; }
  changed() { this.onChange(this.up); }
  on(topic, fn) { this.topics.set(topic, fn); for (const r of this.relays) r.sub([topic]); }
  off(topic) { this.topics.delete(topic); for (const r of this.relays) r.unsub(topic); }
  got(relay, topic, b) { this.topics.get(topic)?.(b, relay); }
  kick() { for (const r of this.relays) r.kick(); }
  close() { for (const r of this.relays) r.close(); }
}

/* ---- 暗号 ---- */
const raw = async b => crypto.subtle.importKey('raw', b, 'HKDF', false, ['deriveBits']);
const hkdf = async (ikm, salt, info, n) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: te.encode(info) }, await raw(ikm), n * 8));
const aes = b => crypto.subtle.importKey('raw', b, 'AES-GCM', false, ['encrypt', 'decrypt']); // 取り出せない鍵として持つ
const secret = async (ikm, salt, info) => { const x = await hkdf(ikm, salt, info, 48); return { key: await aes(x.slice(0, 32)), topic: 'z1/' + b64(x.slice(32)) }; };
export const fromQR = s => secret(s, new Uint8Array(32), 'zero-pair-1');
export const newPair = () => crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
export const pubOf = async k => b64(await crypto.subtle.exportKey('raw', k.publicKey));
// 端末ごとの鍵。QRの秘密だけでは作れないので、後からQRの写真を見られても、前後のやりとりは読めない
export async function agree(mine, theirs, s) { const pub = await crypto.subtle.importKey('raw', unb64(theirs), { name: 'ECDH', namedCurve: 'P-256' }, false, []); return secret(new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, mine.privateKey, 256)), s, 'zero-device-1'); }

// 1台との暗号化された通り道。me/you は向き（a＝スマホ→PC、b＝PC→スマホ）。向きと宛先も検査に含めるので、伝言を別の所へ流し直しても開かない
export class Channel {
  constructor(mesh, { key, topic }, me, onMsg) { Object.assign(this, { mesh, key, out: `${topic}/${me}`, in: `${topic}/${me === 'a' ? 'b' : 'a'}`, seen: new Set(), best: null }); mesh.on(this.in, (b, r) => this.open(b, r, onMsg)); }
  async open(b, relay, onMsg) {
    let m; try { if (b.length < 29) return; m = JSON.parse(td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12), additionalData: te.encode(this.in) }, this.key, b.slice(12)))); } catch { return; } // 鍵の合わないものは黙って捨てる
    this.best = relay; relay.heard = Date.now(); if (this.seen.has(m.n)) return; this.seen.add(m.n); if (this.seen.size > 4000) this.seen.delete(this.seen.values().next().value); onMsg(m);
  }
  async send(m, wide = false) { // 相手の声が届いた中継所があればそこだけ、無ければ全部へ
    const iv = rand(12), ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(this.out) }, this.key, te.encode(JSON.stringify({ ...m, n: rid() })))), b = new Uint8Array(12 + ct.length); b.set(iv); b.set(ct, 12);
    if (!wide && this.best?.up && Date.now() - this.best.heard < 25000 && this.best.pub(this.out, b)) return true; return this.mesh.relays.map(r => r.pub(this.out, b)).some(Boolean);
  }
  close() { this.mesh.off(this.in); }
}
