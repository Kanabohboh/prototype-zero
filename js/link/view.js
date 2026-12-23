// 連携の画面。PC側はQRと端末の一覧、スマホ側は読み取りと状態。
import { esc, clip } from '../text.js';
const TELL = 'やりとりは、インターネット上の公開の中継所を通ります。中身はスマホとPCだけが読める鍵で暗号化します。中継所に分かるのは、通信している時刻・量・IPアドレスです。';
export function hostPage(b, u) {
  const { app, host, brains, h3, p, row, btn, li, sw, svg, el, toast, confirmBox, save, awake, closeSheet } = u, box = el('<div></div>'), list = el('<div></div>'); b.append(box, list); let shown = '', timer, showing = false;
  const stop = () => { clearInterval(timer); if (app.linkView === draw) app.linkView = null; host.endPair(); };
  const qr = async () => {
    showing = true; box.replaceChildren(p('QRを用意しています')); const { default: qrcode } = await import('../../vendor/qrcode.mjs'), s = await host.pair(), url = `${location.origin}${location.pathname}#pair=1.${s}`, q = qrcode(0, 'M'); shown = s; q.addData(url); q.make();
    const n = q.getModuleCount(), k = 6, m = 4, c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = (n + m * 2) * k; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000'; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect((x + m) * k, (y + m) * k, k, k);
    c.className = 'qr'; c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'スマホで読む連携QR'); const st = p(''); st.dataset.st = 1; box.replaceChildren(h3('スマホで読んでください'), c, st, p('ホーム画面のゼロで使うなら、ゼロの「QRを読む」から。Safariで使うなら、カメラアプリでそのまま読めます。'), row(btn('やめる', () => { host.endPair(); showing = false; draw(); }), btn('QRの代わりにリンクをコピー', async () => { try { await navigator.clipboard.writeText(url); toast('コピーしました。10分以内に、自分のスマホだけに送ってください'); } catch { toast('コピーできませんでした'); } }))); tickText();
  };
  const tickText = () => { const st = box.querySelector('[data-st]'); if (!st || !host.q) return; const left = Math.max(0, Math.round((host.q.until - Date.now()) / 1000)); if (!left) { host.endPair(); showing = false; toast('QRの期限が切れました'); return draw(); } st.textContent = `${host.up ? '' : '中継所につないでいます…／'}使えるのは1台・1回だけ／残り${Math.floor(left / 60)}分${String(left % 60).padStart(2, '0')}秒`; };
  const draw = () => {
    if (!box.isConnected) return stop(); if (showing && !host.q) showing = false; if (showing) tickText();
    else { const c = brains.has('chat') && brains.plan.chat; box.replaceChildren(p(c ? `今の頭脳は ${c.label} です。スマホからの質問に、このPCが答えます。` : '先に、この画面を閉じて「ダウンロードして始める」を押してください。モデルが入ると、スマホの頭脳になれます。'), row(btn(host.devs.length ? '別のスマホをつなぐ' : 'スマホとつなぐ（QRを出す）', () => qr().catch(e => { showing = false; draw(); toast(clip(e.message, 80)); }), 'go')), p(TELL)); }
    list.replaceChildren(); if (!host.devs.length) return; list.append(h3('つながっているスマホ')); for (const d of host.devs) { const on = Date.now() - (d.seen || 0) < 90000, x = li(d.name, `${on ? '接続中' : '今は離れています'}・${new Date(d.at).toLocaleDateString('ja-JP')} に登録`, svg('del')); x.setAttribute('aria-label', `${d.name}の連携を外す`); x.onclick = async () => { if (await confirmBox(`${d.name} との連携を外しますか？\nもう一度つなぐにはQRが必要です。`, '外す', true)) { await host.remove(d); draw(); } }; list.append(x); }
    list.append(p(host.up ? `中継所：${host.mesh.relays.length}か所のうち${host.up}か所につながっています` : '中継所につながっていません。インターネットの接続か、会社や学校の通信制限を確かめてください。')); list.append(h3('待ち受け画面'), sw('さわらない時はアバターを大きく出す', '2分さわらないと、黒い背景にアバターだけを出します。マウスを動かすと戻ります', app.settings.saver !== false, v => { app.settings.saver = v; save(); }), row(btn('今すぐ全画面で出す', () => { closeSheet(); app.saver?.enter(true); })), h3('使えるようにしておくこと'), sw('画面を消さない（スリープを防ぐ）', 'このページが見えている間だけ効きます', app.settings.pcAwake !== false, v => { app.settings.pcAwake = v; save(); if (v) awake(); }), p('このページは開いたままにしてください。別の作業をする時は、タブを閉じずに別のウィンドウに分けておくと止まりにくくなります。PCがスリープすると答えられないので、Windowsの設定で「電源接続時はスリープしない」にしておくと安心です。'));
  };
  app.linkView = draw; timer = setInterval(() => box.isConnected ? (showing ? tickText() : 0) : stop(), 1000); draw();
}
export function phonePage(b, u) {
  const { app, pc, pairWith, h3, p, row, btn, el, toast, confirmBox, closeSheet } = u, box = el('<div></div>'); b.append(box); let stream = null, busy = false;
  const off = () => { stream?.getTracks().forEach(t => t.stop()); stream = null; };
  const go = async text => { if (busy) return; busy = true; off(); const st = p('つないでいます'); box.replaceChildren(h3('接続中'), el('<div class="prog"><i style="width:35%"></i></div>'), st); try { await pairWith(text, t => { st.textContent = t; }); closeSheet(); } catch (e) { busy = false; box.replaceChildren(p(e.message), row(btn('もう一度QRを読む', scan, 'go'), btn('戻る', draw))); } };
  const scan = async () => {
    busy = false; const v = el('<video class="cam" playsinline muted></video>'), st = p('PCの画面のQRを、枠いっぱいに写してください。'); box.replaceChildren(v, st, row(btn('やめる', () => { off(); draw(); }), btn('リンクを貼る', () => { off(); paste(); })));
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } }); } catch (e) { box.replaceChildren(p(e.name === 'NotAllowedError' ? 'カメラが許可されていません。端末の設定でこのサイトのカメラを許可するか、カメラアプリでQRを読んでください。' : 'カメラを使えませんでした。カメラアプリでQRを読むか、リンクを貼ってください。'), row(btn('リンクを貼る', paste, 'go'), btn('戻る', draw))); return; }
    if (!v.isConnected) return off(); v.srcObject = stream; await v.play().catch(() => {}); if (!window.jsQR) await new Promise((ok, ng) => { const s = document.createElement('script'); s.src = new URL('../../vendor/jsQR.js', import.meta.url); s.onload = ok; s.onerror = () => ng(new Error('読み取り部品を読み込めませんでした')); document.head.append(s); }).catch(e => { toast(e.message); });
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }); // 画像は端末の中で読むだけ。保存も送信もしない
    const look = () => { if (!stream || !v.isConnected) return off(); if (v.videoWidth && window.jsQR) { const k = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight)); c.width = v.videoWidth * k | 0; c.height = v.videoHeight * k | 0; g.drawImage(v, 0, 0, c.width, c.height); const r = window.jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'dontInvert' }); if (r?.data) { if (/#pair=1\./.test(r.data)) { navigator.vibrate?.(60); return go(r.data); } st.textContent = '別のQRのようです。ゼロの連携QRを写してください。'; } } setTimeout(look, 140); }; look();
  };
  const paste = () => { const i = el('<input class="field" type="url" placeholder="PCでコピーしたリンク" aria-label="連携リンク">'); box.replaceChildren(p('PCの「QRの代わりにリンクをコピー」で取ったリンクを貼ってください。'), i, row(btn('つなぐ', () => go(i.value), 'go'), btn('戻る', draw))); i.focus(); };
  const draw = () => {
    if (!box.isConnected) { if (app.linkView === draw) app.linkView = null; return off(); } if (busy || stream || box.querySelector('input')) return;
    if (!pc.on) return box.replaceChildren(p('PCのブラウザで、このページと同じアドレスを開き、「スマホとつなぐ」を押すとQRが出ます。読むのは最初の1回だけです。'), row(btn('QRを読む', scan, 'go'), btn('リンクを貼る', paste)), p(TELL));
    const i = pc.info || {}; box.replaceChildren(h3({ ok: 'PCとつながっています', find: 'PCを探しています', away: 'PCが見つかりません' }[pc.state] || 'PC'), p(pc.state === 'ok' ? `会話用：${i.chat?.label || 'PCで準備中'}／コード用：${i.code?.label || '会話用で代わりに答えます'}` : pc.state === 'away' ? `PCの電源が入っていて、ゼロのページが開いたままか確かめてください。${pc.mesh?.up ? '' : 'このスマホが中継所につながっていないようです。電波も確かめてください。'}` : '少し待ってください。'), p('性格・カセット・蓄え・会話の記録は、このスマホの中にあります。PCへ送るのは、その返事に必要な文だけです。PCは答え終わると数分で捨て、保存しません。'), p(TELL), row(btn('つなぎ直す', () => { pc.mesh?.kick(); pc.set('find'); pc.hello(); }), btn('連携をやめる', async () => { if (await confirmBox('PCとの連携をやめますか？\nもう一度つなぐにはQRが必要です。', 'やめる', true, '戻る')) { await pc.forget(); draw(); } }, 'ng')));
  };
  app.linkView = draw; draw(); if (app.pairText) { const t = app.pairText; app.pairText = null; go(t); }
}
