import {
  b64decode,
  b64encode,
  b64urlDecode,
  b64urlEncode,
  dec,
  enc,
  randomHex,
} from "../shared/encoding.js";
import { IDE_VERSION } from "./config.js";

const P256_N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
function pemToDer(pem) {
  const body = String(pem)
    .replace(/-----[^-]+-----/g, "")
    .replace(/\s+/g, "");
  return b64decode(body);
}

function bytesToBig(bytes) {
  let h = "";
  for (const b of bytes) h += b.toString(16).padStart(2, "0");
  return h ? BigInt("0x" + h) : 0n;
}

function bigToBytes(x) {
  let h = x.toString(16);
  if (h.length % 2) h = "0" + h;
  const out = [];
  for (let i = 0; i < h.length; i += 2) out.push(parseInt(h.slice(i, i + 2), 16));
  return Uint8Array.from(out);
}

function derInt(bytes) {
  const arr = Array.from(bytes);
  let i = 0;
  while (i < arr.length - 1 && arr[i] === 0) i++;
  let v = arr.slice(i);
  if (v.length === 0 || v[0] & 128) v = [0, ...v];
  return [2, v.length, ...v];
}

function derSig(rBytes, sBytes) {
  const body = derInt(rBytes).concat(derInt(sBytes));
  return Uint8Array.from([48, body.length, ...body]);
}

function derNext(buf, i) {
  const tag = buf[i++];
  let len = buf[i++];
  if (len & 128) {
    const n = len & 127;
    len = 0;
    for (let k = 0; k < n; k++) len = len * 256 + buf[i++];
  }
  return { tag, val: buf.subarray(i, i + len), next: i + len };
}

function sec1Scalar(pem) {
  const der = pemToDer(pem);
  const outer = derNext(der, 0);
  if (outer.tag !== 48) throw new Error("SEC1 私钥结构异常");
  let i = 0;
  let d = null;
  while (i < outer.val.length) {
    const node = derNext(outer.val, i);
    if (node.tag === 4 && !d) d = node.val;
    i = node.next;
  }
  if (!d) throw new Error("SEC1 私钥里没找到私钥标量");
  return d;
}

function spkiPoint(pem) {
  const der = pemToDer(pem);
  const outer = derNext(der, 0);
  if (outer.tag !== 48) throw new Error("公钥结构异常");
  const alg = derNext(outer.val, 0);
  const bits = derNext(outer.val, alg.next);
  if (bits.tag !== 3 || bits.val[0] !== 0 || bits.val[1] !== 4) {
    throw new Error("公钥不是未压缩的 P-256 点");
  }
  return { x: bits.val.subarray(2, 34), y: bits.val.subarray(34, 66) };
}

const ecdsaAlg = { name: "ECDSA", namedCurve: "P-256" };
async function importPrivateKey(pem, pubPem) {
  if (!pem) throw new Error("缺少设备私钥");
  try {
    return await crypto.subtle.importKey("pkcs8", pemToDer(pem), ecdsaAlg, false, ["sign"]);
  } catch (e) {
    if (!pubPem) throw new Error("私钥不是 PKCS#8，且没有公钥可用于 SEC1 转换");
    const d = sec1Scalar(pem);
    const { x, y } = spkiPoint(pubPem);
    return crypto.subtle.importKey(
      "jwk",
      { kty: "EC", crv: "P-256", d: b64urlEncode(d), x: b64urlEncode(x), y: b64urlEncode(y), ext: true },
      ecdsaAlg,
      false,
      ["sign"]
    );
  }
}

async function ecSign(pem, data, pubPem) {
  const key = await importPrivateKey(pem, pubPem);
  const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, data));
  let r = bytesToBig(raw.subarray(0, 32));
  let s = bytesToBig(raw.subarray(32));
  if (s > P256_N >> 1n) s = P256_N - s;
  return b64encode(derSig(bigToBytes(r), bigToBytes(s)));
}

function jwtExp(token) {
  try {
    const json3 = JSON.parse(dec.decode(b64urlDecode(String(token).split(".")[1])));
    let v = Number(json3.exp || json3.TokenExpireAt || 0) || 0;
    if (v > 1e12) v = Math.floor(v / 1e3);
    return v;
  } catch {
    return 0;
  }
}

// chat 网关要求 x-uid，且只认 JWT 里的 data.id（不是 sub）。
function jwtUid(token) {
  try {
    const json3 = JSON.parse(dec.decode(b64urlDecode(String(token).split(".")[1])));
    const d = json3 && json3.data;
    return String((d && d.id) || json3.sub || "");
  } catch {
    return "";
  }
}

async function buildProof(acct, path, clientId, platformCode, refreshToken) {
  const ts = Math.floor(Date.now() / 1e3);
  const nonce = randomHex(16);
  const canonical = ["POST", path, clientId, refreshToken, String(ts), nonce].join("\n");
  const signature = await ecSign(acct.privateKeyPem, enc.encode(canonical), acct.publicKeyPem);
  return {
    proof: { Timestamp: ts, Nonce: nonce, Signature: signature },
    info: {
      DeviceID: String(acct.deviceId || ""),
      MachineID: String(acct.machineId || ""),
      PlatformCode: platformCode,
      DeviceType: "PC",
      DeviceName: String(acct.deviceName || "PC"),
      DeviceModel: String(acct.deviceModel || ""),
      ClientVersion: IDE_VERSION,
      DevicePublicKey: String(acct.publicKeyPem || ""),
      DeviceBrand: String(acct.deviceBrand || ""),
      DeviceCPU: "",
      OSInfo: String(acct.osInfo || "Windows"),
      OSVersion: String(acct.osVersion || "10.0.19045"),
    },
  };
}
export { buildProof, ecdsaAlg, jwtExp, jwtUid };
