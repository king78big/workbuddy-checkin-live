# 瀹夎鏂囨。

浠庨浂鎶婅繖濂楃鍒拌窇鍒拌嚜宸辩殑 Cloudflare 璐﹀彿涓娿€?
瑁呭畬涔嬪悗锛?*Trae 鍜?WorkBuddy 涓や釜骞冲彴**鑷姩绛惧埌銆佺鍒板畬缁欎綘鍙戞秷鎭€侀〉闈笂鑳界湅鍒版瘡涓处鍙峰墿澶氬皯绉垎銆佷粈涔堟椂鍊欏埌鏈熴€?
> **浣跨敤鍓嶅厛璇?[README 椤堕儴鐨勫厤璐ｅ崗璁甝(README.md#鍏嶈矗鍗忚)銆?*
>
> 濡傛灉涓嶄細瀹夎锛氫笅杞戒竴涓?WorkBuddy锛岀敤 DeepSeek 鏈€鏂版ā鍨嬶紝鎶婃湰浠撳簱閾炬帴涓㈢粰瀹冿紝璁╁畠鎸夋湰鏂囨。甯綘瑁呫€?
---

## 鍓嶇疆鍑嗗

- 涓€涓?Cloudflare 璐﹀彿锛堝厤璐圭増澶熺敤锛學orkers 鍏嶈垂棰濆害姣忓ぉ 10 涓囨璇锋眰锛?- 浣犳兂鎵樼鐨勯偅鍑犱釜骞冲彴鐨勭櫥褰曟柟寮忥紙Trae 鐢ㄦ姈闊炽€乄orkBuddy 鐢ㄥ井淇★級
- 涓€涓瘑鐮佺鐞嗗櫒锛歚MASTER_KEY` 涓?`ADMIN_TOKEN` 涓簡閮藉彧鑳介噸缃紝娌℃湁鎵惧洖閫斿緞
- 鏂瑰紡涓€闇€瑕?Node.js锛涙柟寮忎簩闇€瑕佽兘瑁?`wrangler`

> 閮ㄧ讲浠ょ墝锛堝鏋滃凡鏈夛級鍐欏湪 `CLOUDFLARE_TOKEN.md`锛堝凡鍔犲叆 `.gitignore`锛夛紝涓嶈鎻愪氦鍒?git銆佷笉瑕佽创杩涜亰澶?issue/鎴浘銆?
---

## 鏂瑰紡涓€锛歚wb_deploy.mjs`锛堜竴閿紝鎺ㄨ崘锛?
鑴氭湰鏄函 fetch锛屼笉闇€瑕?wrangler锛岃鍙栫幆澧冨彉閲忓悗璋冪敤 Cloudflare API 涓婁紶 `worker.js`锛堥檮甯︾粦瀹氫笌 plain text 鍙橀噺锛夈€?
闇€瑕佷互涓嬬幆澧冨彉閲忥細

| 鐜鍙橀噺 | 蹇呴渶 | 璇存槑 |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | 鉁?| Cloudflare API 浠ょ墝 |
| `CLOUDFLARE_ACCOUNT_ID` | 鏈夐粯璁ゅ€?| 璐︽埛 ID锛岃剼鏈唴缃粯璁ゅ€?|
| `CLOUDFLARE_KV_NAMESPACE_ID` | 鉁?| KV 鍛藉悕绌洪棿 `KV` 鐨?id |
| `CLOUDFLARE_TRAE_KV_NAMESPACE_ID` | 鉁?| `TRAE_KV` 鐨?id |
| `CLOUDFLARE_WB_KV_NAMESPACE_ID` | 鉁?| `WB_KV` 鐨?id |

缂轰换涓€涓繀闇€鍙橀噺锛岃剼鏈細鐩存帴鎶ラ敊閫€鍑猴紱涓変釜 KV 缁戝畾蹇呴』榻愬叏锛屽惁鍒欓儴缃蹭細娓呮帀绾夸笂宸叉湁缁戝畾銆?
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
鑴氭湰鍙笂浼犺剼鏈湰韬紙涓嶈礋璐ｅ缓 KV 鍛藉悕绌洪棿銆佷笉璐熻矗閰?Secret锛夛紝鎵€浠?KV 鍛藉悕绌洪棿瑕佸厛鐢?wrangler 寤哄ソ锛孲ecret锛坄ADMIN_TOKEN`銆乣MASTER_KEY`銆乣GH_PAT`锛夎鍦ㄦ帶鍒跺彴鎴?wrangler 閰嶅ソ锛?
```bash
npm i -g wrangler
wrangler login
wrangler kv namespace create KV
wrangler kv namespace create TRAE_KV
wrangler kv namespace create WB_KV
wrangler secret put ADMIN_TOKEN
wrangler secret put MASTER_KEY
wrangler secret put GH_PAT
```

> 涓変釜 KV 寤哄ソ鍚庣殑 id 鍒嗗埆濉繘 `CLOUDFLARE_KV_NAMESPACE_ID`銆乣CLOUDFLARE_TRAE_KV_NAMESPACE_ID`銆乣CLOUDFLARE_WB_KV_NAMESPACE_ID`銆傝櫧鐒朵唬鐮佸疄闄呯粺涓€璧?`env.KV`锛屼絾涓変釜缁戝畾閮借澹版槑锛屽惁鍒欓儴缃蹭細琚竻鎺夈€?
---

## 鏂瑰紡浜岋細`wrangler deploy --no-bundle`

`wrangler.toml` 宸插０鏄庡ソ涓変釜 KV 缁戝畾涓?`[vars]`锛屾敼濂借嚜宸辩殑鍚嶅瓧涓?KV id 鍚庨儴缃诧細

```bash
npm i -g wrangler
wrangler login
wrangler kv namespace create KV       # 璁颁笅 id锛屽～杩?wrangler.toml
wrangler kv namespace create TRAE_KV
wrangler kv namespace create WB_KV
# 鏀?wrangler.toml 鐨?name 涓庝笁涓?KV id
wrangler secret put ADMIN_TOKEN
wrangler secret put MASTER_KEY
wrangler secret put GH_PAT
wrangler deploy --no-bundle
```

> **`--no-bundle` 蹇呴』鍔?*锛歚worker.js` 宸茬粡鏄墦鍖呬骇鐗╋紝鍐嶈 esbuild 澶勭悊涓€閬嶅彧浼氬紩鍏ラ闄┿€?>
> 鐢?`wrangler.toml` 閮ㄧ讲鏃讹紝**绾夸笂鏈夌殑缁戝畾蹇呴』鍏ㄩ儴澹版槑**锛圞V銆乸lain text 鍙橀噺锛夛紝鍚﹀垯閮ㄧ讲鍚庝細琚竻鎺夛紱Secrets 涓嶇敤澹版槑锛屼笉浼氳鍒犮€?
---

## 鐢熸垚瀵嗛挜

鐢熸垚 `MASTER_KEY`锛堟祻瑙堝櫒鎸?F12 鈫?Console 鈫?绮樿创鎵ц锛夛細

```js
btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
```

杈撳嚭涓€瀹氭槸 **44 涓瓧绗︺€佷互 `=` 缁撳熬**銆傛妸瀹冨瓨杩涘瘑鐮佺鐞嗗櫒銆?
- `MASTER_KEY`锛氬姞瀵嗘墍鏈夎处鍙蜂护鐗岀殑閽ュ寵锛?*涓㈠け = 鍏ㄩ儴閲嶆柊鎵爜锛屾硠闇?= 鍒汉瑙ｅ緱寮€浣犵殑浠ょ墝**銆?- `ADMIN_TOKEN`锛氭帶鍒跺彴鐧诲綍瀵嗙爜 + 绠＄悊鎺ュ彛閴存潈锛岃嚜琛岃缃紝寤鸿 16 浣嶄互涓婏紝鍒拰鍒殑鏈嶅姟鍏辩敤銆?
---

## 鐧诲綍骞舵坊鍔犺处鍙?
鎵撳紑浣犵殑 Worker 鍩熷悕锛坄https://<鍚嶅瓧>.<瀛愬煙>.workers.dev`锛夛紝杈撳叆 `ADMIN_TOKEN` 鐧诲綍銆?
### Trae锛堟姈闊虫壂鐮侊級

鐐广€屾坊鍔犺处鍙枫€嶁啋 鎶栭煶鎵爜纭 鈫?娴忚鍣ㄤ細璺冲埌涓€涓墦涓嶅紑鐨?`127.0.0.1` 椤甸潰锛堟甯革級鈫?澶嶅埗鍦板潃鏍?*鏁存閾炬帴** 鈫?鍥炴帶鍒跺彴绮樺埌鍙充晶杈撳叆妗嗭紙绮樿创鍗崇敓鏁堬級銆?
> 绮樼殑鏄壂鐮佷箣鍚庨偅涓?`127.0.0.1:xxxx/...` 鐨勫湴鍧€锛屼笉鏄墠闈㈡巿鏉冮〉鐨勫湴鍧€銆?
### WorkBuddy锛堝井淇℃壂鐮侊級

鐐广€屾坊鍔犺处鍙枫€嶁啋 鏂扮獥鍙ｆ墦寮€瀹樻柟鐧诲綍椤?鈫?寰俊鎵爜纭 鈫?璐﹀彿鑷姩鍑虹幇锛岀獥鍙ｈ嚜鍔ㄥ叧闂€備簩缁寸爜绾?5鈥? 鍒嗛挓鏈夋晥銆?
> 瀹樻柟鐧诲綍椤电姝㈣鍐呭祵锛屾墍浠ュ紑鐨勬槸鏂扮獥鍙ｃ€?
---

## 閰嶇疆閫氱煡锛堝彲閫変絾寮虹儓寤鸿锛?
鎺у埗鍙板彸涓婅銆岄€氱煡銆嶆寜閽紝涓ょ閫氶亾鍙悓鏃跺紑锛?
**Telegram**
1. 鎵?[@BotFather](https://t.me/BotFather) 鍙?`/newbot`锛屾嬁鍒?Bot Token
2. 缁欎綘鐨?bot 鍙戜竴鏉℃秷鎭紝鐒跺悗璁块棶 `https://api.telegram.org/bot<TOKEN>/getUpdates`锛屽彇 `chat.id`

**QQ 鏈哄櫒浜?*
闇€瑕?AppID銆丼ecret銆乷penid锛圕2C 绉佽亰锛夈€?
濉畬鐐广€屾祴璇曘€嶏紝鏀跺埌灏辫鏄庨€氫簡銆傞厤缃敤 `MASTER_KEY` 鍔犲瘑鍚庡瓨鍦?KV 鐨?`notify:config`锛屼笉钀芥槑鏂囥€?
> QQ 瀹樻柟鏈哄櫒浜烘湁涓诲姩娑堟伅閰嶉锛岄厤棰濈敤瀹岄偅鏉℃帹涓嶅嚭鍘汇€傜湅閲嶃€屾瘡澶╁繀杈俱€嶅氨璁?Telegram 褰撲富閫氶亾銆?
---

## 楠岃瘉瑁呭ソ浜?
鎶?`<鍩熷悕>` 鍜?`<瀵嗙爜>` 鎹㈡帀锛?
```bash
# 1. 鏈嶅姟娲荤潃鍚?curl -H "X-Admin-Token: <瀵嗙爜>" https://<鍩熷悕>/api/ping

# 2. 浣欓鑳戒笉鑳芥嬁鍒帮紙绗竴娆′細鎱?1-3 绉掞紝瑕佺湡鍘讳袱涓钩鍙版煡锛?curl -H "X-Admin-Token: <瀵嗙爜>" "https://<鍩熷悕>/api/balance?force=1"

# 3. 鎵嬪姩璺戜竴娆＄鍒板苟鍐欏揩鐓?curl -X POST -H "X-Admin-Token: <瀵嗙爜>" https://<鍩熷悕>/api/snapshot

# 4. 鐪嬪巻鍙?curl -H "X-Admin-Token: <瀵嗙爜>" "https://<鍩熷悕>/api/history?days=7"
```

绗?2 姝ヨ繑鍥為噷姣忎釜骞冲彴鐨?`total` 搴旇鍜岄〉闈㈤《閮ㄧ殑鍚堣涓€鑷淬€傜 4 姝ョ殑 `notify` 閲岃兘鐪嬪埌涓婃閫氱煡鐨勬椂闂村拰 `ok`銆?
**鏈€鍚庝竴姝ラ獙璇佸畾鏃剁湡鐨勪細鍙?*锛氱瓑涓€娆?Cron 鍒扮偣锛岀湅鎵嬫満鏈夋病鏈夊搷锛屾垨鏌?`/api/history` 閲?`notify.ts` 鐨勬椂闂存埑鍙樻病鍙樸€?
---

## 鍗囩骇涓庡洖婊?
### 鍥炴粴

Worker 鏀寔鐗堟湰鍥炴粴锛屼笉闇€瑕佸彟瀛樻棫鏂囦欢锛?
```bash
wrangler versions list     # 鎵惧埌瑕佸洖閫€鐨勭増鏈?ID
wrangler rollback <version-id>
```

涔熷彲鍦?Cloudflare 鎺у埗鍙?Worker 鈫?Deployments 鈫?閫夊巻鍙茬増鏈?鈫?Rollback銆?
### 鍗囩骇

鏀瑰畬 `worker.js` 鍚庨噸鏂伴儴缃插嵆鍙紙涓ょ鏂瑰紡浠婚€夛級锛?
```bash
wrangler deploy --no-bundle
# 鎴?node wb_deploy.mjs   # 璁板緱鍏堣濂界幆澧冨彉閲?```

> `worker.js` 鏄墦鍖呬骇鐗╋紝娌℃湁 `baseline/` 鎴栬ˉ涓佽剼鏈紝銆岄噸鏂扮敓鎴?worker.js銆嶅氨鏄洿鎺ユ浛鎹㈣繖涓枃浠跺悗閲嶆柊閮ㄧ讲銆?
---

## 瑁呴敊浜嗘€庝箞鏌?
| 鐜拌薄 | 鍘熷洜 | 澶勭悊 |
| --- | --- | --- |
| 鎵撳紑椤甸潰鎻愮ず銆屾湭缁戝畾 KV銆?| 娌″姞 `KV` binding锛屾垨鍙橀噺鍚嶆嫾閿?| Settings 鈫?Variables and Secrets 妫€鏌ワ紝鍙橀噺鍚嶅繀椤绘濂芥槸 `KV` |
| 璐﹀彿鍏ㄩ儴銆屼护鐗屽け鏁堛€?| `MASTER_KEY` 琚敼杩?| 鍒犳帀璐﹀彿閲嶆柊鎵爜锛涚‘璁?`MASTER_KEY` 娌¤鎹?|
| 瀹氭椂璺戝畬娌℃敹鍒伴€氱煡 | 閫氱煡娌￠厤 / QQ 閰嶉鐢ㄥ畬 / 骞冲彴鎺ュ彛鎸備簡 | 椤甸潰涓婄湅銆岄€氱煡 HH:MM 澶辫触銆嶏紝鏈夊氨鏄彂鍑哄幓浜嗚鎷掓敹 |
| 浣欓鏄剧ず `鈥擿 | 璇ュ钩鍙版帴鍙ｈ繖娆″け璐ヤ簡 | 鐐瑰彸涓婅鏃堕棿寮哄埗鍒锋柊锛涜繕涓嶈鐪?`/<骞冲彴>/api/probe` 鐨勫師濮嬭繑鍥?|
| 椤甸潰鑳藉紑浣嗙鍒板叏澶辫触 | 骞冲彴鏀逛簡鎺ュ彛 | 鐢?`/trae/api/probe`銆乣/wb/api/probe` 鐪嬩笂娓歌繑鍥炰粈涔?|
| 閮ㄧ讲鍚庢姤 `SyntaxError` | 绮樼殑浠ｇ爜琚埅鏂紝鎴栬鏋勫缓宸ュ叿浜屾澶勭悊 | 閲嶆柊瀹屾暣绮樿创锛涘埆鐢?`wrangler deploy` 涓嶅甫 `--no-bundle` |
| `wb_deploy.mjs` 鐩存帴閫€鍑?| 缂哄繀闇€鐜鍙橀噺 | 瀵圭収涓婇潰鐨勭幆澧冨彉閲忚〃琛ラ綈锛屽挨鍏舵槸涓変釜 `*_NAMESPACE_ID` |

---

## 瀹夊叏鎻愰啋

- `ADMIN_TOKEN` 鏄敮涓€鍏ュ彛瀵嗙爜锛?*鍒敤寮卞瘑鐮?*锛屽埆鍜屽埆鐨勬湇鍔″叡鐢?- `MASTER_KEY` 涓㈠け = 鍏ㄩ儴閲嶆柊鎵爜锛涙硠闇?= 鍒汉瑙ｅ緱鍑轰綘鐨勮处鍙蜂护鐗岋紝鍚屾牱涓ラ噸
- 璐﹀彿浠ょ墝鍦?Worker 鍐呭瓨閲屽繀鐒舵湁涓€鍒绘槸鏄庢枃鈥斺€旂敤涓嶇敤鍙栧喅浜庝綘淇′笉淇¤嚜宸辫繖濂楅儴缃?- 闈炲畼鏂瑰伐鍏凤紝骞冲彴鎺ュ彛闅忔椂鍙兘鍙橈紱绛惧埌琛屼负鍙兘杩濆弽鏈嶅姟鏉℃锛?*璐﹀彿椋庨櫓鑷礋**
- 澶氳处鍙枫€佹壒閲忚窇鏇村鏄撹Е鍙戦鎺э紝寤鸿鍙粰鑷繁鐨勮处鍙风敤
- 閮ㄧ讲浠ょ墝鍐欏湪 `CLOUDFLARE_TOKEN.md`锛堝凡鍔犲叆 `.gitignore`锛夛紝涓嶈鎻愪氦鍒?git銆佷笉瑕佽创杩涜亰澶?issue/鎴浘
