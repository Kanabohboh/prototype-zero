// アプリの中で、引っ越しの荷物を受け取る画面
import { receive } from './move.js';
const A = window.zeroApp, h = document.querySelector('#h'), t = document.querySelector('#t');
if (!A?.next) { h.textContent = 'ここは、アプリ専用のページです'; t.textContent = 'ゼロのPCアプリが、引っ越しの時に開きます。'; }
else receive(A.next, A.ack, s => { t.textContent = s; }).then(() => { h.textContent = '引っ越しました'; t.textContent = 'ゼロを開きます'; setTimeout(() => A.moved(), 900); }, e => { h.textContent = '途中で止まりました'; t.textContent = `${e.message}。アプリを開き直して、もう一度はじめてください。元のブラウザーのデータは、そのまま残っています。`; });
