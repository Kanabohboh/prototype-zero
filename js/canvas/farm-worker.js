import { handle } from './farm.js';
let q = Promise.resolve(); // 頼まれた順に1つずつ
onmessage = ({ data: { i, ...m } }) => { q = q.then(() => handle(m)).then(r => postMessage({ i, r }), e => postMessage({ i, e: String(e.message || e) })); };
