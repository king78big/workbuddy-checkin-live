# Trae + WorkBuddy 姣忔棩绛惧埌 路 Cloudflare Worker锛堝寮虹増锛?
鎶?**Trae** 鍜?**WorkBuddy** 涓や釜骞冲彴鐨勬瘡鏃ョ鍒版惉鍒颁簯绔細涓嶇敤寮€鐢佃剳銆佷笉鐢ㄨ瀹㈡埛绔€佷笉鐢ㄥ畧鏃堕棿銆傚悇鐧诲綍涓€娆℃妸璐﹀彿鎵樼杩涘幓锛屼箣鍚?Worker 鑷繁缁湡浠ょ墝銆佹寜鏃剁鍒帮紝绛惧畬缁欎綘鍙戞秷鎭紝椤甸潰涓婅繕鑳界湅鍒版瘡涓处鍙峰墿澶氬皯绉垎銆佷粈涔堟椂鍊欏埌鏈熴€?
鍏ㄩ儴浠ｇ爜鍦?`worker.js` 涓€涓枃浠堕噷锛屾槸鎵撳寘浜х墿锛屾病鏈夋瀯寤烘楠ゃ€佹病鏈夎繍琛屾椂渚濊禆銆?
> **浣跨敤鍓嶅繀璇伙細鏈〉搴曢儴鐨勩€屽厤璐ｅ崗璁€嶃€?* 杩欐槸闈炲畼鏂瑰伐鍏凤紝鎺ュ彛鍧囦负閫嗗悜鎵€寰楋紝璐﹀彿椋庨櫓鑷礋銆?>
> **绗竴娆￠儴缃诧紵鐪?[INSTALL.md](INSTALL.md)**锛屼粠寤?Worker 鍒伴獙璇侀€氱煡锛屽叏绋嬬害 5 鍒嗛挓銆?>
> 鏈」鐩熀浜?[ggzhzc/workbuddy-trae-checkin](https://github.com/ggzhzc/workbuddy-trae-checkin) 鐨勯儴缃蹭骇鐗╁仛澧炲己锛屼笉鏄師浣滅殑鍙戝竷鐗堛€傚師浣滄湭澹版槑寮€婧愯鍙紝鐩稿叧鏉冨埄褰掑師浣滆€咃紱濡傚師浣滆€呮彁鍑哄紓璁紝鏈」鐩皢绔嬪嵆涓嬫灦銆?
---

## 鏀寔鐨勫钩鍙?
|        | Trae          | WorkBuddy     |
| ------ | ------------- | ------------- |
| 鍔犺处鍙?  | 鎶栭煶鎵爜          | 寰俊鎵爜          |
| 绛惧埌鍐呭  | 姣忔棩绉垎棰嗗彇        | 姣忔棩绛惧埌          |
| 鍒楄〃鏄剧ず  | 鍓╀綑绉垎銆佹渶鏃╁埌鏈?    | 鍓╀綑绉垎銆佹渶鏃╁埌鏈?    |

涓や釜骞冲彴鍏辩敤涓€濂楅儴缃层€佷竴濂?`KV`锛屾暟鎹寜 `trae:` / `wb:` 鍓嶇紑闅旂銆?
---

## 鍔熻兘鐗规€?
1. **鑷姩绛惧埌**锛欳ron 瀹氭椂璺戯紝鎴栨墜鍔ㄧ偣銆屽叏閮ㄧ鍒般€嶃€佹墦 `/cron`銆乣/api/run-all`锛屽悓涓€濂?`runAll()` 閾捐矾锛岀瀹屽繀鍙戞眹鎬婚€氱煡銆?2. **姣忚处鍙峰墿浣欑Н鍒?+ 鍒版湡鏃堕棿**锛氱洿鎺ユ煡骞冲彴璧勬簮鎺ュ彛锛屾樉绀恒€岃繕鏈変綑棰濈殑鍖呴噷鏈€鏃╄繃鏈熺殑閭ｄ竴涓€嶏紝鐐瑰紑琛屽唴鏄庣粏鍙湅鍏ㄩ儴绉垎鍖呫€?3. **鏀剁泭瓒嬪娍**锛氭瘡杞鍒板悗鎶婂綋鏃ユ暟鎹啓杩?KV `hist:log:{platform}`锛屾粴鍔ㄤ繚鐣?120 澶╋紝鍓嶇鐢?30 澶╁埌璐︽姌绾裤€?4. **閫氱煡缁撴灉鍙**锛氭瘡娆￠€氱煡缁撴灉鍐欒繘 KV `notify:last`锛岄〉闈㈠彸涓婅鏄剧ず銆岄€氱煡 HH:MM 宸插彂 / 澶辫触銆嶃€?5. **鍙屼繚闄?GitHub 閫氶亾**锛歐orker 姣忔瀹氭椂璺戝畬锛岃繕浼氳Е鍙戝彟涓€涓粨搴撶殑 GitHub Actions workflow锛堣涓嬫枃 Secrets 璇存槑锛夈€?
---

## 鏋舵瀯涓庢暟鎹瓨鍌?
- **鍗曟枃浠?*锛歚worker.js` 鏄墦鍖呬骇鐗╋紝鐩存帴閮ㄧ讲锛屼笉鑳藉啀浜ょ粰 esbuild 浜屾鎵撳寘銆?- **涓や釜骞冲彴妯″潡**锛歚Trae`銆乣WorkBuddy` 涓や釜妯″潡鍚勮嚜澶勭悊鐧诲綍鎬併€佷护鐗岀画鏈熶笌绛惧埌锛涢《灞?`index_default` 缁熶竴閴存潈銆佽皟搴︺€佸彂閫氱煡銆佸啓蹇収銆?- **KV 瀛樺偍锛堢粺涓€ `env.KV` + 鍓嶇紑锛?*锛?  - `trae:*` / `wb:*`锛氬悇骞冲彴璐﹀彿銆佺櫥褰曟€?  - `bal:cache`锛氫綑棰濈紦瀛橈紙2 鍒嗛挓锛?  - `hist:log:trae` / `hist:log:wb`锛?20 澶╃鍒板巻鍙?  - `notify:config` / `notify:last`锛氶€氱煡閰嶇疆涓庢渶杩戠粨鏋?  - `daydone:*`锛氬綋鏃ュ箓绛夋爣璁帮紙宸茬鍒欒烦杩囷紝涓嶉噸澶嶅彂閫氱煡锛?- **鍔犲瘑**锛氳处鍙蜂护鐗岀敤 `MASTER_KEY` 缁?HKDF-SHA256 娲剧敓瀛愬瘑閽ュ悗 AES-GCM 鍔犲瘑瀛樿繘 KV锛屼笉钀芥槑鏂囥€?- **瀵嗛挜鐨勭湡鐩?*锛氫唬鐮侀噷 `traeEnv()` / `wbEnv()` 鍒嗗埆鎶?`TRAE_MASTER_KEY` / `WB_MASTER_KEY` 濉垚鍚屼竴涓?`env.MASTER_KEY`锛宍kvFor()` 涔熺粺涓€璧?`env.KV` 鍔犲墠缂€銆傛墍浠?*瀹為檯鐢熸晥鐨勫姞瀵嗗瘑閽ュ彧鏈変竴涓?`MASTER_KEY`**锛沗TRAE_KV` / `WB_KV`銆乣TRAE_MASTER_KEY` / `WB_MASTER_KEY` 鏄嚎涓婁繚鐣欑殑鍏煎缁戝畾銆?
---

## 鐜瑕佹眰

- 涓€涓?Cloudflare 璐﹀彿锛堝厤璐圭増澶熺敤锛學orkers 鍏嶈垂棰濆害姣忓ぉ 10 涓囨璇锋眰锛?- 鏂瑰紡涓€锛坄wb_deploy.mjs`锛夛細鏈満鏈?Node.js
- 鏂瑰紡浜岋紙wrangler锛夛細鏈満鑳借 `wrangler`锛堥€氳繃 npm/pnpm锛?- 涓€涓瘑鐮佺鐞嗗櫒锛歚MASTER_KEY` 涓?`ADMIN_TOKEN` 涓簡閮藉彧鑳介噸缃?
---

## 閮ㄧ讲姝ラ

涓ょ鏂瑰紡浠婚€夊叾涓€锛屼簩鑰呴儴缃茬殑閮芥槸鍚屼竴涓?`worker.js` 鎵撳寘浜х墿銆?
### 鏂瑰紡涓€锛歚wb_deploy.mjs`锛堢函 fetch锛屼笉闇€瑕?wrangler锛?
鑴氭湰璇诲彇鐜鍙橀噺骞惰皟鐢?Cloudflare API 涓婁紶鑴氭湰锛岄渶瑕佽繖浜涚幆澧冨彉閲忥細

| 鐜鍙橀噺 | 蹇呴渶 | 璇存槑 |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | 鉁?| Cloudflare API 浠ょ墝 |
| `CLOUDFLARE_ACCOUNT_ID` | 鏈夐粯璁ゅ€?| 璐︽埛 ID锛岃剼鏈唴缃粯璁ゅ€?|
| `CLOUDFLARE_KV_NAMESPACE_ID` | 鉁?| KV 鍛藉悕绌洪棿 `KV` 鐨?id |
| `CLOUDFLARE_TRAE_KV_NAMESPACE_ID` | 鉁?| `TRAE_KV` 鐨?id |
| `CLOUDFLARE_WB_KV_NAMESPACE_ID` | 鉁?| `WB_KV` 鐨?id |

缂轰换涓€涓繀闇€鍙橀噺锛岃剼鏈細鐩存帴鎶ラ敊閫€鍑恒€備笁涓?KV 缁戝畾蹇呴』榻愬叏锛屽惁鍒欓儴缃蹭細鎶婄嚎涓婂凡鏈夌粦瀹氭竻鎺夈€?
```bash
export CLOUDFLARE_API_TOKEN='<浣犵殑浠ょ墝>'
export CLOUDFLARE_ACCOUNT_ID='<浣犵殑璐︽埛 id>'
export CLOUDFLARE_KV_NAMESPACE_ID='<KV id>'
export CLOUDFLARE_TRAE_KV_NAMESPACE_ID='<TRAE_KV id>'
export CLOUDFLARE_WB_KV_NAMESPACE_ID='<WB_KV id>'
node wb_deploy.mjs
```

Windows PowerShell 绛変环鍐欐硶锛?
```powershell
$env:CLOUDFLARE_API_TOKEN='<浣犵殑浠ょ墝>'
$env:CLOUDFLARE_ACCOUNT_ID='<浣犵殑璐︽埛 id>'
$env:CLOUDFLARE_KV_NAMESPACE_ID='<KV id>'
$env:CLOUDFLARE_TRAE_KV_NAMESPACE_ID='<TRAE_KV id>'
$env:CLOUDFLARE_WB_KV_NAMESPACE_ID='<WB_KV id>'
node wb_deploy.mjs
```

> `wb_deploy.mjs` 褰撳墠涓嶆鏌?PUT 鍝嶅簲鐘舵€侊紝鎴愬姛涓庡惁闇€鑷繁鐪嬪搷搴斾綋閲岀殑 `success` 瀛楁锛屾垨闅忓悗璁块棶椤甸潰纭銆?
### 鏂瑰紡浜岋細`wrangler deploy --no-bundle`

`wrangler.toml` 宸插０鏄庡ソ涓変釜 KV 缁戝畾涓?`[vars]`锛屾敼濂借嚜宸辩殑鍚嶅瓧涓?KV id 鍚庣洿鎺ラ儴缃诧細

```bash
npm i -g wrangler
wrangler login
wrangler kv namespace create KV       # 璁颁笅杩斿洖鐨?id锛屽～杩?wrangler.toml
wrangler kv namespace create TRAE_KV
wrangler kv namespace create WB_KV
# 鏀?wrangler.toml 鐨?name 涓庝笁涓?KV id
wrangler secret put ADMIN_TOKEN
wrangler secret put MASTER_KEY
wrangler secret put GH_PAT
wrangler deploy --no-bundle
```

> **`--no-bundle` 蹇呴』鍔?*锛歚worker.js` 宸茬粡鏄墦鍖呬骇鐗╋紝鍐嶈 esbuild 澶勭悊涓€閬嶅彧浼氬紩鍏ラ闄┿€?>
> 鐢?`wrangler.toml` 閮ㄧ讲鏃讹紝**绾夸笂鏈夌殑缁戝畾蹇呴』鍏ㄩ儴澹版槑**锛圞V銆乸lain text 鍙橀噺锛夛紝鍚﹀垯閮ㄧ讲鍚庝細琚竻鎺夛紱Secrets 涓嶅湪 toml 閲屽０鏄庯紝wrangler 涓嶄細鍒犻櫎绾夸笂宸叉湁鐨?Secret銆?
---

## Secrets 涓庡彉閲忚鏄?
### Secrets

| Secret | 蹇呴渶 | 璇存槑 |
| --- | --- | --- |
| `ADMIN_TOKEN` | 鉁?| 鎺у埗鍙扮櫥褰曞瘑鐮?+ 绠＄悊鎺ュ彛閴存潈锛岃嚜琛岃缃紝寤鸿 16 浣嶄互涓?|
| `MASTER_KEY` | 鉁?| 鍞竴瀹為檯鐢熸晥鐨勫姞瀵嗗瘑閽ワ細32 瀛楄妭闅忔満鍊肩殑 base64锛?4 瀛楃锛宍=` 缁撳熬锛夛紝鍔犲瘑鎵€鏈夎处鍙蜂护鐗屻€?*涓㈠け = 鍏ㄩ儴閲嶆柊鎵爜** |
| `GH_PAT` | 鉁咃紙鐢ㄤ簬鍙岄€氶亾锛?| GitHub Personal Access Token锛岃Е鍙戝彟涓€涓粨搴撶殑 Actions workflow |
| `TRAE_MASTER_KEY` | 鍏煎淇濈暀 | 浠ｇ爜涓敱 `traeEnv()` 鐢?`MASTER_KEY` 濉厖锛屽疄闄呬笉鍗曠嫭璇?|
| `WB_MASTER_KEY` | 鍏煎淇濈暀 | 浠ｇ爜涓敱 `wbEnv()` 鐢?`MASTER_KEY` 濉厖锛屽疄闄呬笉鍗曠嫭璇?|
| `QODER_MASTER_KEY` | 鍘嗗彶閬楃暀 | 浠ｇ爜涓凡鏃?Qoder 閫昏緫锛屼笉鍐嶄娇鐢?|
| `CRON_SECRET` | 鍙€?| `/cron` 鐙珛閴存潈瀵嗛挜锛涙湭閰嶇疆鏃跺洖閫€鐢?`ADMIN_TOKEN` |

鐢熸垚 `MASTER_KEY`锛堟祻瑙堝櫒 F12 鈫?Console锛夛細

```js
btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
```

缁撴灉涓€瀹氭槸 **44 涓瓧绗︺€佷互 `=` 缁撳熬**銆?
### 鏂囨湰鍙橀噺锛坴ars锛?
| 鍙橀噺 | 鍊?| 璇存槑 |
| --- | --- | --- |
| `GH_REF` | `main` | 瑙﹀彂 workflow 鐨勫垎鏀?|
| `GH_REPO` | `king78big/workbuddy-daily-actions` | 琚Е鍙戠殑 GitHub 浠撳簱 |
| `GH_WORKFLOW` | `workbuddy.yml` | 琚Е鍙戠殑 workflow 鏂囦欢鍚?|

Worker 鐨?`scheduled` 姣忔璺戝畬绛惧埌鍚庯紝浼氶€氳繃 `GH_PAT` 璋冪敤 GitHub Actions `dispatches` 鎺ュ彛瑙﹀彂 `king78big/workbuddy-daily-actions` 鐨?`workbuddy.yml`锛坄/trigger-github` 鎺ュ彛涔熷彲鎵嬪姩瑙﹀彂锛夈€?
### KV 鍛藉悕绌洪棿缁戝畾

`wrangler.toml` 澹版槑浜嗕笁涓粦瀹氾細`KV`銆乣TRAE_KV`銆乣WB_KV`銆備唬鐮佸疄闄呯粺涓€璧?`env.KV` 鍔犲墠缂€锛坄trae:` / `wb:`锛夛紝浣?*涓変釜缁戝畾閮ㄧ讲鏃堕兘瑕佸０鏄庡叏**锛屽惁鍒?`wrangler` / `wb_deploy.mjs` 浼氭竻鎺夌嚎涓婂凡鏈夌粦瀹氥€?
---

## 鎺ュ彛鍒楄〃

閴存潈鏂瑰紡锛氱鐞嗘帴鍙ｇ敤 `X-Admin-Token` 璇锋眰澶达紙鎴?`Authorization: Bearer <token>`銆乣?token=<token>`锛夛紱`/cron` 鐢?`X-Cron-Secret` 鎴?`?key=`锛堝洖閫€ `ADMIN_TOKEN`锛夈€?
| 璺緞 | 鏂规硶 | 閴存潈 | 璇存槑 |
| --- | --- | --- | --- |
| `/` 鎴?`/index.html` | GET | 椤甸潰鍐呯櫥褰?| 鎺у埗鍙伴〉闈?|
| `/cron` | GET | Cron Secret | 鎵嬪姩瑙﹀彂鍏ㄩ噺绛惧埌锛堝綋鏃ュ凡绛惧垯骞傜瓑鐭矾锛?|
| `/oauth/callback` | GET | 鏃?| Trae OAuth 鍥炶皟 |
| `/oauth/probe` | GET | 鏃?| 鎺㈤拡锛岃繑鍥?`ok` |
| `/api/ping` | GET | ADMIN_TOKEN | 瀛樻椿妫€鏌?|
| `/api/run-all` | POST | ADMIN_TOKEN | 鎵嬪姩鍏ㄩ噺绛惧埌锛坄?force=1` 寮哄埗锛?|
| `/api/balance` | GET | ADMIN_TOKEN | 鍚勫钩鍙颁綑棰濓紙`?force=1` 寮哄埗鍒锋柊锛岄粯璁?2 鍒嗛挓缂撳瓨锛?|
| `/api/history` | GET | ADMIN_TOKEN | 绛惧埌鍘嗗彶锛坄?days=N`锛変笌鏈€杩戦€氱煡鐘舵€?|
| `/api/snapshot` | POST | ADMIN_TOKEN | 鍐欏綋鏃ュ揩鐓?|
| `/api/notify` | GET/POST | ADMIN_TOKEN | 璇诲彇 / 淇濆瓨閫氱煡閰嶇疆 |
| `/api/notify/test` | POST | ADMIN_TOKEN | 鍙戦€佹祴璇曢€氱煡 |
| `/qq/openid-helper.mjs` | GET | 鏃?| QQ openid 杈呭姪鑴氭湰 |
| `/trae` 鎴?`/wb` | GET | 鏃?| 302 閲嶅畾鍚戝洖棣栭〉 |
| `/trae/*` | * | 瀛愭ā鍧楄嚜琛岄壌鏉?| 杞彂 Trae 骞冲彴鎺ュ彛锛堝惈 `/trae/api/run`锛?|
| `/wb/*` | * | 瀛愭ā鍧楄嚜琛岄壌鏉?| 杞彂 WorkBuddy 骞冲彴鎺ュ彛 |
| `/trigger-github` | GET/POST | ADMIN_TOKEN | 瑙﹀彂 GitHub Actions workflow |
| 鍏跺畠 | * | 鈥?| 杩斿洖 `{"error":"not found"}` 404 |

---

## 瀹氭椂浠诲姟锛圕ron锛?
Cloudflare Cron **鍙 UTC**锛屾崲绠椾负 **鍖椾含鏃堕棿 = UTC + 8**銆俙wrangler.toml` 榛樿宸查厤锛?
| Cron | 鍖椾含鏃堕棿 |
| --- | --- |
| `10 0 * * *` | 08:10 |

鎯充竴澶╄窇澶氭鍙啀鍔狅紙姣忚窇涓€娆″彂涓€鏉￠€氱煡锛夛細

| Cron | 鍖椾含鏃堕棿 |
| --- | --- |
| `10 0 * * *` | 08:10 |
| `17 4 * * *` | 12:17 |
| `37 15 * * *` | 23:37 |

閰嶇疆浣嶇疆锛歐orker 鈫?Settings 鈫?Triggers 鈫?Cron Triggers銆傜鍒版帴鍙ｅ箓绛夛紝澶氳窇涓嶄細閲嶅鍔犲垎锛屼絾姣忔閮戒細鍙戜竴鏉￠€氱煡锛涗笉鎯充竴澶╂敹澶氭潯锛屽彧鐣?`10 0 * * *` 鍗冲彲銆?
---

## 甯歌闂

**瀹氭椂浠诲姟涓轰粈涔堜笉鍙戦€氱煡锛?*
鍏堢湅椤甸潰鍙充笂瑙掓湁娌℃湁銆岄€氱煡 HH:MM 澶辫触銆嶏細鏈夊氨鏄彂鍑哄幓浜嗕絾瀵规柟鎷掓敹锛圦Q 閰嶉鐢ㄥ畬绛夛級锛屾病鏈夊氨鏄病璺戞垨娌￠厤閫氱煡銆?
**浣欓鍜屽鎴风鏄剧ず鐨勫樊鍑犲崄锛?*
鎺ュ彛杩斿洖鐨勬槸瀹炴椂鍊硷紝椤甸潰鏈?2 鍒嗛挓缂撳瓨锛堢偣鍙充笂瑙掓椂闂村己鍒跺埛鏂帮級銆傜偣寮€璐﹀彿琛岀湅绉垎鍖呮槑缁嗭紝鑳藉涓婃槸鍝竴涓寘銆?
**`MASTER_KEY` 涓簡浼氭€庢牱锛?*
鎵€鏈夎处鍙蜂护鐗岃В涓嶅紑锛岀瓑鍚屼簬鍏ㄩ儴閲嶆柊鎵爜銆傛病鏈夊悗闂紝鎵句笉鍥炴潵銆?
**涓轰粈涔堝彧鏈変竴涓?`MASTER_KEY`锛?*
浠ｇ爜閲?`traeEnv()` / `wbEnv()` 閮芥妸骞冲彴瀛愭ā鍧楃殑 `*_MASTER_KEY` 濉垚鍚屼竴涓?`env.MASTER_KEY`锛屾墍浠ュ彧闇€缁存姢涓€涓姞瀵嗗瘑閽ャ€?
---

## 鍏嶈矗鍗忚

**浣跨敤鏈」鐩墠璇峰畬鏁撮槄璇汇€傜户缁娇鐢ㄥ嵆瑙嗕负鏃犳潯浠舵帴鍙椾互涓嬪叏閮ㄦ潯娆俱€?*

1. **鏈」鐩笌瀹樻柟鏃犲叧銆?* 涓?Trae銆乄orkBuddy 鍙婂叾浠讳綍鍏宠仈鍏徃銆佽繍钀ユ柟鍧囨棤浠讳綍鍏崇郴锛屾湭鑾锋巿鏉冦€佹湭鑾疯鍙€佹湭鑾疯儗涔︺€傚悕绉颁粎鐢ㄤ簬鎻忚堪鍔熻兘瀵硅薄銆?2. **鎵€鏈夋帴鍙ｅ潎涓洪€嗗悜鎵€寰椼€?* 骞冲彴鏂归殢鏃跺彲鑳戒慨鏀规帴鍙ｃ€佸姞瀵嗘柟寮忔垨椋庢帶绛栫暐锛屽鑷村姛鑳藉け鏁堛€佽处鍙峰紓甯告垨鏁版嵁涓㈠け锛屾湰椤圭洰涓嶅鍙敤鎬т笌绋冲畾鎬т綔浠讳綍鎵胯銆?3. **璐﹀彿椋庨櫓鑷礋銆?* 鑷姩绛惧埌銆侀鍙栫Н鍒嗙瓑琛屼负鍙兘杩濆弽骞冲彴鏈嶅姟鏉℃锛屽彲鑳藉鑷撮檺娴併€佹竻绌虹Н鍒嗐€佸皝绂佽处鍙枫€備娇鐢ㄥ嵆瑙嗕负浣犺嚜鎰挎壙鎷呭叏閮ㄥ悗鏋滐紝浣滆€呬笉鎵挎媴浠讳綍璐ｄ换銆?4. **瀵嗛挜涓庢暟鎹敱浣犺嚜琛屼繚绠°€?* 鎵€鏈夎处鍙蜂护鐗屽姞瀵嗗悗瀛樻斁鍦ㄤ綘鑷繁鐨?Cloudflare KV 涓紝`MASTER_KEY` 涓€鏃︿涪澶辨棤娉曟壘鍥炪€備綔鑰呮棤娉曡闂€佷笉浼氭敹闆嗐€佷篃鏃犺兘鍔涙仮澶嶄綘鐨勪换浣曟暟鎹€?5. **涓嶄綔浠讳綍鎷呬繚銆?* 鏈蒋浠舵寜銆岀幇鐘躲€嶆彁渚涳紝涓嶉檮甯︿换浣曟槑绀烘垨鏆楃ず鐨勬媴淇濄€傚洜浣跨敤鎴栨棤娉曚娇鐢ㄦ湰杞欢瀵艰嚧鐨勪换浣曠洿鎺ャ€侀棿鎺ャ€侀檮甯︺€佹儵缃氭€ф崯澶憋紝浣滆€呬竴寰嬩笉鎵挎媴璐ｄ换銆?6. **涓婃父褰掑睘銆?* 鏍稿績浠ｇ爜鏉ヨ嚜 [ggzhzc/workbuddy-trae-checkin](https://github.com/ggzhzc/workbuddy-trae-checkin)锛屾湰椤圭洰鏄湪鍏堕儴缃蹭骇鐗╀笂鍋氱殑澧炲己锛岄潪鍘熶綔鑰呭彂甯冪増銆傚師浣滄湭澹版槑寮€婧愯鍙紝鐩稿叧鏉冨埄褰掑師浣滆€咃紱濡傚師浣滆€呮彁鍑哄紓璁紝鏈」鐩皢绔嬪嵆涓嬫灦銆?7. **绂佹鍟嗙敤涓庡敭鍗栥€?* 涓嶅緱灏嗘湰椤圭洰鎴栧叾淇敼鐗堢敤浜庡敭鍗栥€佷粯璐逛唬閮ㄧ讲銆佸紩娴佹敹璐圭瓑鍟嗕笟鐢ㄩ€旓紝涓嶅緱绉婚櫎鏈厤璐ｅ崗璁€?8. **鍚堣涔夊姟鍦ㄤ娇鐢ㄨ€呫€?* 浣犻渶鑷纭鎵€鍦ㄥ湴鍖烘硶寰嬩笌骞冲彴鏉℃鍏佽姝ょ被鑷姩鍖栨搷浣滐紝鍥犺繚瑙勪骇鐢熺殑娉曞緥璐ｄ换鐢变綘鎵挎媴銆?
**涓嶆帴鍙椾互涓婃潯娆撅紝璇风珛鍗冲仠姝娇鐢ㄥ苟鍒犻櫎鏈」鐩叏閮ㄥ唴瀹广€?*

---

## 闄勶細浠撳簱涓庡煙鍚?
- GitHub 浠撳簱锛歨ttps://github.com/king78big/workbuddy-checkin-live
- Release v2.0.0锛歨ttps://github.com/king78big/workbuddy-checkin-live/releases/tag/v2.0.0
- 鐢熶骇鍩熷悕锛歨ttps://work.king1337.xyz/ 銆?https://workbuddy-checkin.king78big.workers.dev/
- 閮ㄧ讲浠ょ墝锛氬啓鍦?`CLOUDFLARE_TOKEN.md`锛堝凡鍔犲叆 `.gitignore`锛夛紝涓嶈鎻愪氦鍒?git銆佷笉瑕佽创杩涜亰澶?issue/鎴浘銆?