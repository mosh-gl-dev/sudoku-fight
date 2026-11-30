# פריסת שרת ה־Production ב־Fly.io (שלב 14)

המדריך הזה מקים את שרת המשחק שבודקי הבטא וגרסת החנות מתחברים אליו. הוא **אפליקציה נפרדת** מה־Staging:
מסד נתונים משלה, סודות משלה וכתובת משלה. האימג' הוא אותו אימג' (`Dockerfile`), וההגדרות ב־`fly.production.toml`.

| | Staging | Production |
|---|---|---|
| קובץ ההגדרות | `fly.toml` | `fly.production.toml` |
| שם האפליקציה ב־Fly | `sudoku-fight-staging` | `sudoku-fight-prod` |
| הכתובת | `https://sudoku-fight-staging.fly.dev` | `https://sudokufight.app` (D128, סעיף 11א). ‏`sudoku-fight-prod.fly.dev` עובד גם, רק לבדיקות שלנו |
| מי מתחבר | בניות `preview` (APK פנימי) | בניות `production` (TestFlight, ‏Play והחנויות) |
| `SENTRY_ENVIRONMENT` | `staging` | `production` |

ההקמה של Staging, ‏flyctl ו־Neon מוסברת ב־README ("פריסה ל־Fly.io (Staging)"). כאן רק מה ששונה או נוסף.
כל הפקודות מהשורש של הריפו, ב־Git Bash.

**מכונה אחת בדיוק, באזור `fra`.** ‏Colyseus מחזיק את החדרים ואת ה־Matchmaking בזיכרון של התהליך, ולכן שתי מכונות הן שני עולמות נפרדים.
בכל `fly deploy` יש `--ha=false`, ואף פעם לא `fly scale count 2`. כשצריך יותר כוח, מגדילים את המכונה (סעיף 10).

---

## 0. מה צריך לפני (משה)

- [ ] ‏flyctl מותקן, ו־`fly auth login` עם החשבון שלך.
- [ ] Firebase מוכן לפי [`docs/FIREBASE-SETUP.md`](FIREBASE-SETUP.md), כולל Analytics (סעיף 8א שם). צריך את ה־Project ID.
- [ ] הכניסה עם Google לאתר הניהול (סעיף 9א שם): הספק Google דלוק, אפליקציית Web ‏"Sudoku Fight Admin" (ה־`apiKey` וה־`appId`), והכתובת של השרת ב־Authorized domains.
- [ ] חשבון Sentry (‏sentry.io, התוכנית החינמית מספיקה לבטא).
- [ ] חשבון Neon, או ההחלטה להשתמש ב־Postgres של Fly (סעיף 2).
- [x] הדומיין לשרת: ‏`sudokufight.app` (משה קנה ב־Cloudflare ב־30.10.2026, D128). הכתובת נכנסת לתוך האפליקציה בזמן הבנייה, ושינוי שלה דורש גרסה חדשה בחנויות. ההגדרה: סעיף 11א.

## 1. האפליקציה ב־Fly

```
fly apps create sudoku-fight-prod
```

- אם השם תפוס: בוחרים שם אחר, ומעדכנים את `app` ב־`fly.production.toml` ואת `-a` בפקודות כאן. הכתובת באפליקציה (`EXPO_PUBLIC_SERVER_HOST` בפרופיל `production` של `apps/mobile/eas.json`) נשארת `sudokufight.app`, ו־`fly certs add` (סעיף 11א) רץ עם השם החדש.
  ‏`sudokufight.app` צריך להיות ב־Authorized domains של Firebase (`docs/FIREBASE-SETUP.md` סעיף 9א). בלעדיו הכניסה עם Google לאתר הניהול נכשלת (`auth/unauthorized-domain`), ובלי סיסמה אין דרך אחרת להיכנס.
- לא משתמשים ב־`fly launch`. הוא כותב `fly.toml` משלו, ודורס את של ה־Staging.

## 2. מסד הנתונים: Postgres עם גיבויים

**המלצה: Neon**, כמו ב־Staging, אבל **פרויקט נפרד**.

1. ב־https://console.neon.tech יוצרים פרויקט `sudoku-fight-prod`, באזור **AWS Europe Central 1 (Frankfurt)**.
2. ב־"Connect" מכבים את **Connection pooling**, ומעתיקים את ה־connection string. הוא מתחיל ב־`postgresql://` ונגמר ב־`?sslmode=require`.
   ‏Neon מוסיף היום בסוף גם `&channel_binding=require`: מוחקים את החלק הזה (ה־driver שלנו, postgres.js, לא משתמש בו, ושולח למסד כל פרמטר שהוא לא מכיר כהגדרה).
3. **גיבויים:** ב־Neon יש שחזור לנקודת זמן (Point-in-time restore). בתוכנית החינמית חלון השחזור קצר.
   לפני ההשקה כדאי לעבור לתוכנית בתשלום עם חלון של כמה ימים. לבדוק את המספרים העדכניים בדף התמחור של Neon.
4. גיבוי ידני (מומלץ לפני כל פריסה עם מיגרציה חדשה, ופעם בשבוע בבטא). צריך `pg_dump` במחשב, בגרסה של השרת או חדשה ממנו:
   ```
   pg_dump --format=custom --file=backup-$(date +%Y%m%d).dump 'postgresql://…?sslmode=require'
   ```
   את הקובץ שומרים מחוץ לריפו. יש בו מיילים של שחקנים.

את הטבלאות לא יוצרים ידנית: השרת מריץ את המיגרציות (`apps/server/drizzle`) בכל הפעלה, לפני שהוא מקבל חיבורים.

**במקום Neon, ‏Postgres של Fly:**

```
fly postgres create --name sudoku-fight-prod-db --region fra --initial-cluster-size 1 --vm-size shared-cpu-1x --volume-size 1
fly postgres attach sudoku-fight-prod-db --app sudoku-fight-prod
```

- ה־`attach` מגדיר את `DATABASE_URL` לבד, ומדפיס אותו **פעם אחת**. שומרים אותו במנהל הסיסמאות.
- הגיבוי שם הוא snapshot יומי של ה־volume (`fly volumes snapshots list`). זה מסד שאתה מנהל בעצמך, ולכן Neon עדיף.
- **מדיניות הפרטיות מציינת את Neon** כספק של מסד הנתונים (סעיף "עם מי המידע משותף", ‏`apps/server/src/legal/privacy.ts`). עם Postgres של Fly, מבקשים מ־Claude להסיר את Neon משם **לפני** שהכתובת נמסרת לחנויות.

## 3. Sentry לשרת

1. ב־Sentry: **Create Project** ← הפלטפורמה **Node.js** (או Express) ← השם `sudoku-fight-server`.
2. מעתיקים את ה־**DSN**: ‏Project Settings ← **Client Keys (DSN)**. הוא נראה כך: `https://<key>@<org>.ingest.sentry.io/<id>`.
3. **פרטיות**, ב־Project Settings ← **Security & Privacy**:
   - **Data Scrubber**: דלוק. **Use Default Scrubbers**: דלוק.
   - **Prevent Storing of IP Addresses**: דלוק.

   השרת כבר לא שולח מידע אישי: בלי headers, ‏cookies, גוף הבקשה, query string או כתובות IP, ומיילים ו־tokens נמחקים מההודעות (`apps/server/src/monitoring/redact.ts`). ההגדרות האלה הן שכבה שנייה.
4. **התראות:** ‏Alerts ← **Create Alert** ← "Issues" ← "A new issue is created", עם מייל אליך. אפשר לסנן ל־`environment:production`.
5. את אותו DSN אפשר לתת גם ל־Staging, בחלון שלך עם `Read-Host` (`docs/MOSHE-TODO.md` ‏D8). הדיווחים מופרדים לפי environment.

## 4. הסודות

**משה מגדיר בעצמו**, בחלון PowerShell משלו ולא דרך Claude, את הערכים שלא נכנסים לצ'אט (`docs/MOSHE-TODO.md` ‏D11 ו־D8):

- `DATABASE_URL`: הסוד האמיתי.
- `SENTRY_DSN` (מסעיף 3): באותה דרך, כמו ב־D8.
- `ADMIN_SESSION_SECRET` (לא חובה): נוצר אקראית בחלון שלך, **ערך אחר לכל שרת** (Staging ו־Production). כשהכניסה היא רק עם Google, **הוא לבדו חותם על החיבורים לאתר הניהול**: מי שיודע אותו יכול לייצר חיבור לכל כתובת שב־`ADMIN_EMAILS`. לכן הוא סוד, כמו סיסמה.
- `ADMIN_PASSWORD` (לא חובה): באותה דרך.

מה שמודבק ל־`Read-Host` לא נשמר בהיסטוריה של PowerShell. לכן לא כותבים את הערך עצמו בתוך הפקודה:

```powershell
cd C:\Users\mosheg\Documents\ReactNative\sudoku-fight
$db = Read-Host "Paste the PRODUCTION Neon connection string"
$dsn = Read-Host "Paste the Sentry DSN"
fly secrets set --stage -a sudoku-fight-prod "DATABASE_URL=$db" "SENTRY_DSN=$dsn"
Remove-Variable db, dsn
```

- בלי Sentry עדיין: משמיטים את השורה של `$dsn` ואת `"SENTRY_DSN=$dsn"`. עם Postgres של Fly: את `DATABASE_URL` כבר הגדיר ה־`attach` (סעיף 2).

ואם רוצים להישאר מחוברים לאתר הניהול גם אחרי פריסה (לא חובה), הסוד נוצר ונשמר בלי שיוצג:

```powershell
$session = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
fly secrets set --stage -a sudoku-fight-prod "ADMIN_SESSION_SECRET=$session"
Remove-Variable session
```

**השאר לא סודיים**, ו־Claude מגדיר אותם (ב־Fly ולא בריפו, כי הריפו ציבורי). לפני כן Claude בודק שכל רשומה ב־`ADMIN_EMAILS` היא כתובת מייל:

```
fly secrets set -a sudoku-fight-prod --stage \
  FIREBASE_PROJECT_ID='sudoku-fight-1a2b3' \
  ADMIN_EMAILS='you@example.com, other@example.com' \
  FIREBASE_WEB_API_KEY='<apiKey של אפליקציית ה־Web>' \
  FIREBASE_WEB_APP_ID='<appId של אפליקציית ה־Web>' \
  INVITE_URL='https://<הדף או הקישור להזמנה>' \
  LEGAL_CONTACT_EMAIL='privacy@<הדומיין>' \
  LEGAL_OPERATOR_NAME='<השם שמופיע כמפעיל>'
fly secrets list -a sudoku-fight-prod
```

| סוד | מה | בלעדיו |
|---|---|---|
| `DATABASE_URL` | ה־connection string מסעיף 2 (עם Postgres של Fly: כבר הוגדר). **סוד: משה מגדיר בעצמו** | השרת לא עולה |
| `FIREBASE_PROJECT_ID` | ה־Project ID מ־Firebase. לא סוד, אבל נשמר כאן כדי ש־`fly.production.toml` יישאר בלי ערכים של פרויקט | חשבונות ומשחק מדורג כבויים (503). גם הכניסה עם Google לאתר הניהול |
| `ADMIN_EMAILS` | חשבונות ה־Google שמותר להם להיכנס לאתר הניהול, מופרדים בפסיקים. **לא כותבים אותם בריפו** | אין כניסה עם Google |
| `FIREBASE_WEB_API_KEY`, ‏`FIREBASE_WEB_APP_ID` | ה־`apiKey` וה־`appId` של אפליקציית ה־Web ‏"Sudoku Fight Admin" ב־Firebase (`docs/FIREBASE-SETUP.md` סעיף 9א). ציבוריים מטבעם | אין כניסה עם Google (בלי `APP_ID` הכניסה עובדת) |
| `SENTRY_DSN` | מסעיף 3. משה מגדיר בעצמו (D8) | אין דיווחי שגיאות |
| `INVITE_URL` | הקישור של "הזמן חברים" בטבלת המובילים [D27] | הכפתור לא מוצג |
| `LEGAL_CONTACT_EMAIL`, ‏`LEGAL_OPERATOR_NAME` | כתובת הקשר והשם בדפים המשפטיים (`/legal/*`). **המייל שלך לא מתפרסם בלי החלטה שלך**: עדיף תיבה ייעודית | הדפים מציגים placeholder ופס "טיוטה" |
| `ADMIN_PASSWORD` (לא חובה) | סיסמה לאתר הניהול, בנוסף ל־Google. לפחות 8 תווים, ולא `sudoku-admin-dev`. **סוד: משה מגדיר בעצמו**, ערך אחר לכל שרת | אין כניסה עם סיסמה |
| `ADMIN_SESSION_SECRET` (לא חובה) | לפחות 32 תווים אקראיים, ערך אחר לכל שרת. **סוד: משה מייצר ומגדיר בעצמו** (למעלה). חותם על החיבורים לאתר הניהול | כל הפעלה מחדש או פריסה מוציאה את המנהלים, ונכנסים שוב עם Google |

- **אתר הניהול דלוק** כשיש לפחות שיטת כניסה אחת: Google (שלושת ה־`FIREBASE_*` ו־`ADMIN_EMAILS`), או `ADMIN_PASSWORD`. בלי אף אחת הוא כבוי (503).
- ערך לא תקין ב־`ADMIN_EMAILS` או ב־`FIREBASE_WEB_*` (למשל `a@gmail,com` במקום `a@gmail.com`) **לא מפיל את השרת**: הוא מכבה רק את הכניסה עם Google, והלוג אומר `admin Google sign-in off: …` עם מה שלא תקין.

- **לא סודות, ולכן ב־`[env]` של `fly.production.toml`:** ‏`NODE_ENV=production`, ‏`TRUST_PROXY=1` (‏proxy אחד של Fly לפני השרת, לא `true`), ‏`RATING_OPTION` [D7], ‏`ADMIN_TZ` ו־`SENTRY_ENVIRONMENT=production`.
- `--stage` שומר בלי להפעיל מחדש. הפריסה בסעיף 5 מפעילה עם כולם.

### 4א. משחק עם חברים (1.0.4): הקישור לחדר
הקישור לחדר הוא `https://sudokufight.app/r/<code>` (D128; ההחלטה C1 של משה, `docs/MOSHE-TODO.md`). השרת מגיש את הדף בדפדפן, ואת הקבצים שמאמתים שהאפליקציה שלנו רשאית לפתוח את הקישורים האלה (אפיון 5.4.5). **אף אחד מאלה לא סוד,** ולכן הם ב־`[env]` של `fly.production.toml` (הם כבר שם, בהערה):

| הגדרה | מה | בלעדיה |
|---|---|---|
| `ANDROID_APP_LINK_SHA256` | טביעות האצבע (SHA-256) של **כל מפתח שחותם על האפליקציה** בייצור, מופרדות בפסיקים: מפתח EAS, ואחרי שלב F7 גם Play App Signing (‏`docs/MOSHE-TODO.md`, ‏B8). **לא** מפתח הבדיקות של `npm run apk`: הוא ציבורי, ושרת ייצור מסרב לעלות איתו | ‏`/.well-known/assetlinks.json` מחזיר 404, והקישור נפתח בדפדפן ולא באפליקציה ("פתח באפליקציה" בדף עדיין עובד) |
| `IOS_APP_ID` | ‏`<Team ID>.com.mosheg.sudokufight`, כשתהיה בנייה ל־iOS | אין `apple-app-site-association` |
| `STORE_URL_ANDROID`, ‏`STORE_URL_IOS` | הדפים בחנויות, לדף בדפדפן | הדף מציג "האפליקציה עדיין בבדיקות" במקום קישור לחנות |
| `FRIENDS_JOINS_PER_10_MIN`, ‏`FRIENDS_JOINS_PER_10_MIN_PER_IP` (לא חובה) | הגבלות הקצב של הכניסה לחדרים (20 ו־60 כברירת מחדל; `FRIENDS_CREATES_PER_HOUR` נמחק בשלב 18) | ברירות המחדל |

- **ב־staging** (`fly.toml`) הרשימה כוללת מאז 30.10.2026 את המפתח של המחשב הזה (`npm run apk -- --key`), כדי שה־APK מהמחשב ייפתח מהקישור. מפתח הבדיקות הציבורי ו־`ANDROID_APP_LINK_ALLOW_DEBUG_KEY` כבר לא שם. **בייצור אסור להגדיר את `ANDROID_APP_LINK_ALLOW_DEBUG_KEY`** (`deploy.test.ts` בודק). השרת מזהיר בעלייה כשזה דלוק.
- **בדיקה אחרי פריסה:** `https://sudokufight.app/.well-known/assetlinks.json` מחזיר JSON עם טביעות האצבע, ו־`/r/123456` מחזיר את הדף.
- **הדומיין (D128):** ‏`sudokufight.app` נקבע לפני הבנייה הראשונה לחנות, ולכן אין קישורים לייצור ב־`fly.dev`. האפליקציה מאמתת את הקישורים (`autoVerify`) מול הכתובת שהיא נבנתה מולה, ולכן `assetlinks.json` חייב לעבוד ב־`sudokufight.app` (סעיף 11א). מעבר לדומיין אחר בעתיד: גרסה חדשה בחנות, וקישורים ישנים בוואטסאפ ימשיכו להוביל ל־`sudokufight.app`.
- **מכונה אחת:** טבלת החדרים בזיכרון של השרת. אם יעברו לכמה מכונות, היא תעבור ל־Redis או ל־Postgres, ו־Colyseus ל־RedisDriver. עד אז `fly.production.toml` נשאר עם מכונה אחת.
- **פריסה סוגרת את החדרים הפתוחים,** כמו שהיא מסיימת משחקים. מי שבחדר רואה "החדר נסגר.".

### 4א2. החדרים הציבוריים (שלב 20): דולקים גם ב־production (D201)
- **המתג `rooms.public` דולק גם ב־production** (01-SPEC D201; משה, 29.11.2026: "הכל דלוק. למה מתג סגור"). ב־`fly.production.toml` אין `ROOMS_PUBLIC_DEFAULT`, וברירת המחדל היא `on`; ב־staging הוא `"on"` במפורש. כדי לכבות: המתג "חדרים ציבוריים" באתר הניהול (מיד, בלי deploy). `apps/server/test/deploy.test.ts` בודק ששני הקבצים לא מכבים אותו.
- **המתג באתר הניהול** ("חדרים ציבוריים: המתג", בדף "חדרים") מכבה ומדליק **בלי הפעלה מחדש,** והאפליקציות רואות אותו בבדיקה הבאה של `/health`. כשמכבים, כל חדר ציבורי הופך לפרטי מיד, ומי שבפנים נשאר. לפני שמדליקים שוב: בודקים את הסף ב"מדדי החדרים" באותו דף.
- **הזיכרון ותקציב החיבורים** (אפיון החדרים 16.7): **החלטה פתוחה של משה לפני ההשקה.** היום `fly.production.toml` עולה עם 512MB, ‏`soft_limit` 800, ‏`hard_limit` 1000, ו־`ROOMS_MAX_CONNECTIONS` לא מוגדר (400), כלומר החדרים הציבוריים דולקים על המכונה הקטנה. ב־staging: ‏1GB, ‏1600/2000, ו־`ROOMS_MAX_CONNECTIONS = "800"`.
  - **להשאיר כך:** מספיק ל־Internal testing ולבודקים של Closed testing. תקציב החדרים הוא 400 חיבורים, ומעבר לו השרת מסרב לכניסות חדשות לחדרים.
  - **להעלות לפני ההשקה לציבור:** קודם בדיקת עומס מול Postgres אמיתי (`npm run load-server` ו־`npm run load-rooms` ב־`apps/server`, מול שרת בדיקה, אף פעם לא מול production), ואז `fly scale memory 1024 -a sudoku-fight-prod`, `soft_limit`/`hard_limit` ו־`CONNECTIONS_HARD_LIMIT` יחד (1600/2000/"2000", כמו ב־staging), ו־`ROOMS_MAX_CONNECTIONS = "800"`. מכונה של 1GB עולה יותר.
  - השרת מסרב לעלות עם `ROOMS_PUBLIC_RULES` כש־`NODE_ENV=production`: זו הגדרה של בדיקת העומס בלבד.
- **migration ‏0015** (רק תוספות) רץ לבד בפריסה; שרת של שלב 18 רץ עליו.

### 4ב. הבוט הסמוי ומודול ה־QA: כבויים בייצור
- `STEALTH_BOT_ENABLED` לא מוגדר (כלומר `false`) בייצור. **כך הוא נשאר עד שמשה אומר אחרת** (D90). ב־staging הוא `"true"` מאז 20.10.2026 (משה: "להדליק"), והמתג באתר הניהול מחליט אם הוא משחק.
- **הגדרות של staging בלבד לא נכנסות ל־`fly.production.toml`:** ‏`QA_*` (מודול ה־QA, כבוי כברירת מחדל), ‏`STEALTH_*` ו־`ANDROID_APP_LINK_ALLOW_DEBUG_KEY`. ‏`apps/server/test/deploy.test.ts` נכשל אם אחת מהן מופיעה שם.
- כשמדליקים: `STEALTH_BOT_ENABLED = "true"` ב־`[env]`, ואחר כך המתג "בוט סמוי" באתר הניהול מדליק ומכבה **בלי הפעלה מחדש**. שינוי של משתנה סביבה מפעיל מחדש את השרת, ומסיים כל משחק מדורג שרץ, ולכן לכיבוי מהיר משתמשים במתג. שאר ההגדרות (`STEALTH_BOT_QUEUES`, ‏`STEALTH_BOT_AFTER_MS`, ‏`STEALTH_BOT_HIDE_NOBODY`, ‏`STEALTH_PERSONA_POOL_MAX`) בברירת המחדל שלהן (`apps/server/.env.example`).
- אף סוד לא נכנס לקובץ בריפו. `apps/server/test/deploy.test.ts` בודק שאין סודות ב־`fly.toml` וב־`fly.production.toml`.

## 5. פריסה

```
fly deploy --config fly.production.toml --ha=false
```

- הבנייה רצה בשרת הבנייה של Fly. לא צריך Docker במחשב.
- **אם יש git:** כדאי להוסיף `--env GIT_SHA=$(git rev-parse --short HEAD)`. כך ב־Sentry רואים מאיזה commit כל שגיאה.
  בלי זה שם הגרסה ב־Sentry הוא `sudoku-fight-server@0.1.0+deployment-…` (המזהה של הפריסה ב־Fly).
- **בכל פריסה המכונה מתחלפת**, ומשחקים שרצים באותו רגע נקטעים. הם נסגרים כ־`serverRestart`, בלי שינוי דירוג. לכן פורסים בשעות שקטות.
- **קודם השרת, ורק אחר כך האפליקציה** (ב־Staging וב־Production): פורסים את השרת החדש, ורק אחריו מחלקים APK חדש או משחררים גרסה בחנויות.
  - **סוגי ההפרעות (D47, 17.10.2026):** אפליקציה 1.0.0 קורסת כשהיא מקבלת סוג הפרעה שהיא לא מכירה. השרת החדש נותן למשחק רק את הסוגים שכל האפליקציות בו מכירות, ולאפליקציה שלא אומרת אילו (1.0.0) רק את שלושת הישנים. לכן הוא חייב לרוץ לפני שהאפליקציה החדשה, עם שלושת הסוגים החדשים, מגיעה לשחקנים.
  - שרת ישן עם אפליקציה חדשה עובד, אבל במשחק מקוון יש רק את שלושת הסוגים הישנים (אפיון 7.2, ופריט 2.18 ב־[DECISIONS-PENDING](DECISIONS-PENDING.md)).
  - **אימון בשלבים (גרסה 1.0.2):** הסדר הוא Staging, ‏APK ‏1.0.2 מול Staging, Production, ורק אחריו האפליקציה לשחקנים (`RELEASE-CHECKLIST.md`, "גרסה 1.0.2").
    - ה־migration ‏0008 (`user_levels`, ‏`level_xp_days`) רץ לבד כשהשרת עולה. **אין צורך ב־`db:seed-puzzles`:** המאגר המדורג לא השתנה. אין סוד חדש: `LEVEL_XP_CARRY_OVER` לא חובה (ברירת המחדל `true`, D55).
    - אפליקציה 1.0.2 מול שרת ישן שומרת את הכוכבים בטלפון, אבל ה־XP והסנכרון מחכים (404 על `/v1/me/levels`), ושרת ישן דוחה את חבילות האירועים של השלבים, והן אובדות.
  - **גרסה 1.2.0 (הבנייה הראשונה ל־Google Play):** מסד ה־Production חדש, ולכן בהפעלה הראשונה רצות כל המיגרציות, עד 0015. אין שרת ישן ואין אפליקציה ישנה מול Production, כך שהסעיפים למעלה על 1.0.0 ועל 1.0.2 נוגעים רק ל־Staging. הסדר נשאר: קודם השרת והבדיקות של סעיף 6 ב־`https://sudokufight.app`, ורק אחר כך בניית ה־AAB (`docs/MOSHE-TODO.md` ‏F6).
  - **וכך בכל פעם שמספר השלבים גדל, נוסף סוג שלב, או נוסף שדה או ערך לאירועי השלבים:** קודם השרת. שרת ישן מדלג בסנכרון על שלב שהוא לא מכיר (`unknown`), אבל דוחה כולה חבילת אירועים שיש בה מספר שלב, סוג או ערך שהוא לא מכיר.

## 6. בדיקה אחרי פריסה

```
fly status -a sudoku-fight-prod
fly logs -a sudoku-fight-prod
curl https://sudokufight.app/health
```

- עד שהתעודה של `sudokufight.app` מוכנה (סעיף 11א), אותן בדיקות ב־`https://sudoku-fight-prod.fly.dev`.
- ב־`fly status`: מכונה אחת, במצב `started`, והבדיקה של `/health` במצב `passing`.
- ב־`fly logs` (השורה המלאה):
  `[server] production, database Postgres, admin site on (Google sign-in for 3 addresses), Sentry on (production, sudoku-fight-server@0.1.0+…, traces 0.05)`
  (המספר הוא כמה כתובות יש ב־`ADMIN_EMAILS`. הכתובות עצמן לא מודפסות.)
- ‏`/health` מחזיר `{"ok":true,"engine":"…","protocol":…}`. זו גם הבדיקה של Fly כל 15 שניות. היא עוברת רק אחרי שהמסד פתוח והמיגרציות רצו.
- **בגרסה 1.2.0:** ‏`/health` מחזיר `{"ok":true,"engine":"0.4.0","protocol":1}`. בלוג יש `stealth bot off (STEALTH_BOT_ENABLED=false)` ו־`QA module off (QA_ENABLED=false)`, ו־`https://sudokufight.app/admin/api/qa/runs` מחזיר 503 (`qaDisabled`).
- **מגרסה 1.0.2:** באתר הניהול נפתח הדף "שלבים" (`#/levels`). ושמירה ושחזור של כוכבים: מטלפון עם 1.0.2 משחקים שלב, ובטלפון שני עם אותו חשבון הוא חוזר (`docs/LEVELS-DEVICE-CHECKS.md` בדיקה 7).
- **אזהרות שאסור לראות בלוג:** `accounts disabled` (חסר `FIREBASE_PROJECT_ID`), ‏`admin site disabled`, ‏`admin Google sign-in off` (חסרה הגדרה של הכניסה עם Google, והאזהרה אומרת איזו), ‏`no ranked puzzles` (סעיף 7), ‏`LEGAL_CONTACT_EMAIL or LEGAL_OPERATOR_NAME is not set`.
- **Sentry עובד?** ב־Sentry ← Issues, עם הסינון `environment:production`. שגיאה ראשונה תופיע רק כשתקרה שגיאה אמיתית. כדי לבדוק מיד, שולחים הודעת בדיקה מתוך המכונה:
  ```
  fly ssh console -a sudoku-fight-prod
  ```
  ובתוך המכונה (שורה אחת):
  ```
  cd /app && node -e "const S=require('@sentry/node');S.init({dsn:process.env.SENTRY_DSN,environment:'production'});S.captureMessage('deploy check');S.flush(5000).then(()=>console.log('sent'))"
  exit
  ```
  תוך דקה ההודעה `deploy check` מופיעה ב־Issues. מסמנים אותה כ־Resolved.

## 7. מאגר הלוחות המדורג

משחק מדורג לא מתחיל בלי לוחות מהמאגר המדורג (`pool='ranked'`, אפיון 20). הם לא נמצאים באפליקציה, ונטענים פעם אחת למסד.
הסקריפט מריץ קודם את המיגרציות, ולכן אפשר להריץ אותו לפני הפריסה הראשונה או אחריה. מריצים אותו שוב אחרי כל שינוי במאגר: הוא רק מעדכן.

**עם Neon** (המסד נגיש מהאינטרנט, עם TLS):

```
DATABASE_URL='postgresql://…?sslmode=require' npm run db:seed-puzzles
```

**עם Postgres של Fly**, דרך `fly proxy`. חלון אחד:

```
fly proxy 15432:5432 -a sudoku-fight-prod-db
```

חלון שני. את המשתמש, הסיסמה ושם המסד לוקחים מה־`DATABASE_URL` ששמרת בסעיף 2, ומחליפים רק את הכתובת והפורט:

```
DATABASE_URL='postgres://<user>:<password>@localhost:15432/<db>?sslmode=disable' npm run db:seed-puzzles
```

- שכחת את ה־`DATABASE_URL`? `fly ssh console -a sudoku-fight-prod -C "printenv DATABASE_URL"`.
- הפלט אומר כמה לוחות נכתבו, וכמה יש לכל סוג (היעד: לפחות 2,000 לכל סוג, אפיון 20).
- **לוח מדורג שיצא מהקובץ לא נמחק** [D43]: הסקריפט מסמן אותו `retired_at`, והשרת לא בוחר בו יותר. משחקים שמורים והיסטוריית הלוחות ממשיכים להצביע עליו. הפלט מדפיס כמה לוחות כאלה יש לכל סוג.
- **כשהמאגר משתנה ושרת כבר רץ:** קודם deploy של השרת החדש, ורק אחר כך `db:seed-puzzles`. שרת ישן לא מכיר את `retired_at`, ובמקום לדלג על לוחות שפרשו הוא היה בוחר גם בהם.
  - **במסד חדש (ה־Production הראשון, 1.2.0):** הפלט מראה 2,000 בכל סוג, ואף לוח שפרש. אין שרת ישן, ולכן אפשר לטעון לפני הפריסה הראשונה.
  - במסד שנטען לפני השינוי של 2026-10-15 (מספר הגלויים, [D43]; כך ב־Staging): כל 2,000 הלוחות המדורגים של "מהיר" ושל "רגיל" מתחלפים. הפלט אמור להראות 2,000 בכל סוג, ועוד 2,000 שפרשו ב"מהיר" וב"רגיל". ב"קשה" אין שינוי.
- אחר כך: `fly apps restart sudoku-fight-prod`, ובלוג לא מופיעה יותר האזהרה `no ranked puzzles`.

## 8. אתר הניהול והדפים המשפטיים

- **אתר הניהול:** https://sudokufight.app/admin. נכנסים עם חשבון Google שב־`ADMIN_EMAILS` (סעיף 4), או עם `ADMIN_PASSWORD` אם הוגדרה.
  - **יש בו פעולות** (אפיון 3.5 ו־27.3): סגירת דיווחים, איפוס שם, השעיית חשבון וביטול השעיה. כל פעולה נרשמת ב"יומן פעולות" עם הכתובת של המנהל.
  - **הפעולות רק בכניסה עם Google.** כניסה עם `ADMIN_PASSWORD` רואה הכל, אבל פעולה מקבלת `googleRequired`: הסיסמה משותפת, והיומן לא יידע מי פעל. אם הגדרת סיסמה, שמור אותה כמו כל סוד.
  בלוג מופיע `admin sign-in: <הכתובת>` בכל כניסה. הכתובת `sudokufight.app` צריכה להיות ב־Authorized domains של Firebase (`docs/FIREBASE-SETUP.md` סעיף 9א), וגם `sudoku-fight-prod.fly.dev` אם נכנסים דרכו.
- **הדפים המשפטיים** (הכתובות שנכנסות לחנויות ולאפליקציה):
  - https://sudokufight.app/legal/privacy (מדיניות פרטיות; ‏`?lang=en` לאנגלית)
  - https://sudokufight.app/legal/terms (תנאי שימוש)
  - https://sudokufight.app/legal/delete-account (מחיקת חשבון, לטופס של Google Play)
- אלה הכתובות שנמסרות לחנויות (D128). את הכתובת ב־`fly.dev` לא נותנים לאף אחד: אם יום אחד עוברים ספק, היא תפסיק לעבוד.

## 9. חזרה לגרסה קודמת (Rollback)

```
fly releases -a sudoku-fight-prod --image
fly deploy --config fly.production.toml --ha=false --image registry.fly.io/sudoku-fight-prod:deployment-<המזהה של הגרסה הטובה>
```

- `fly releases --image` מציג כל פריסה עם האימג' שלה. פורסים מחדש את האימג' של הגרסה האחרונה שעבדה. אין בנייה, וזה לוקח פחות מדקה.
- **המיגרציות הולכות רק קדימה.** אם הגרסה החדשה הוסיפה מיגרציה, קוד ישן בדרך כלל ממשיך לעבוד (המיגרציות כאן מוסיפות ולא מוחקות). אבל אם לא:
  משחזרים את המסד לנקודת זמן שלפני הפריסה (Neon: ‏Restore, או Branch מנקודת זמן), ורק אז פורסים את האימג' הישן.
- **מ־1.0.2 חזרה ל־1.0.1:** ה־migration ‏0008 רק מוסיף שתי טבלאות, ולכן השרת של 1.0.1 רץ עליו כמו שהוא, בלי שחזור. הכוכבים שנשמרו בינתיים נשארים בטבלאות, ושוב בשימוש כשהשרת החדש חוזר. בינתיים טלפונים עם 1.0.2 שומרים את הכוכבים אצלם (404 על `/v1/me/levels`).
- סוד שגוי: `fly secrets set -a sudoku-fight-prod <שם>=<ערך נכון>`. המכונה עולה מחדש עם הערך החדש.

## 10. ניטור ותחזוקה

| מה | איפה |
|---|---|
| שגיאות בשרת | Sentry ← Issues, ‏`environment:production`. מגיע מייל על כל issue חדש (סעיף 3) |
| הלוג החי | `fly logs -a sudoku-fight-prod` |
| מצב המכונה והבדיקות | `fly status -a sudoku-fight-prod`, וגם בלוח של Fly ← Monitoring |
| זיכרון, CPU וחיבורים | הלוח של Fly ← Metrics (‏Grafana) |
| קריסות באפליקציה | Firebase ← Crashlytics (רק מבניות release) |
| שימוש באפליקציה | אתר הניהול (סעיף 8), ו־Firebase ← Analytics |

- **מה נשלח ל־Sentry:** שגיאות 500 בנתיבי ה־HTTP (לפי תבנית הנתיב, למשל `/v1/games/:id/replay`), שגיאות בחדרי המשחק וה־Matchmaking, ‏promise rejection שלא טופל (השרת ממשיך לרוץ), ו־exception שלא נתפס (הדיווח נשלח, ואז התהליך יוצא עם קוד 1 ו־Fly מעלה אותו מחדש).
  בנוסף, 5% מבקשות ה־HTTP נמדדות לביצועים (`SENTRY_TRACES_SAMPLE_RATE`). אף פעם לא `/health`, אתר הניהול, הדפים המשפטיים או המשחקים עצמם (WebSocket).
- **Sentry לא זמין?** השרת לא מושפע: השליחה ברקע, וכל כישלון שלה נבלע.
- **מכונה גדולה יותר** (כשהזיכרון מתקרב לתקרה): `fly scale memory 1024 -a sudoku-fight-prod`, או `fly scale vm shared-cpu-2x -a sudoku-fight-prod`. **לא** `fly scale count`.
  אם נוצרה בטעות מכונה שנייה: `fly scale count 1 -a sudoku-fight-prod`.
- **מי נכנס לאתר הניהול:** Claude בודק שכל רשומה היא כתובת מייל, ומגדיר `fly secrets set -a sudoku-fight-prod ADMIN_EMAILS='…'` (כל הרשימה מחדש).
  המכונה עולה מחדש, וכתובת שהוסרה מאבדת את הגישה מיד, גם אם היא כבר מחוברת. מיד אחר כך: `fly logs -a sudoku-fight-prod --no-tail`.
  צריך לראות `admin site on (Google sign-in for <מספר> addresses)`, ולא `admin Google sign-in off`. רשימה עם טעות לא מפילה את השרת ולא עוצרת משחקים: היא רק מכבה את הכניסה עם Google, והאזהרה בלוג אומרת מה לא תקין. מתקנים באותה פקודה.
- **החלפת סיסמת הניהול** (אם יש): `fly secrets set -a sudoku-fight-prod ADMIN_PASSWORD=…`.

## 11. הכתובת של השרת באפליקציה, לפי פרופיל EAS

הכתובת נכנסת לקוד כש־Metro בונה אותו (`EXPO_PUBLIC_*`, ‏`apps/mobile/src/config/server.ts`). לכן כל פרופיל ב־`apps/mobile/eas.json` מגדיר אותה ב־`env` שלו:

| פרופיל | לשם מה | השרת |
|---|---|---|
| `development` | Development Build במחשב שלך | מה שב־`apps/mobile/.env.local` (‏Metro במחשב) |
| `preview` | APK פנימי לבדיקות מהירות | `sudoku-fight-staging.fly.dev`, פורט 443, ‏`SECURE=true` |
| `production` | TestFlight, ‏Play Closed testing והחנויות | `sudokufight.app` (D128), פורט 443, ‏`SECURE=true` |

- **הגנה:** בנייה בפרופיל `production` ב־EAS **נכשלת** אם הכתובת היא `localhost`, כתובת ברשת המקומית, placeholder, או בלי `SECURE=true` (`apps/mobile/app.config.ts`). כמו ההגנה של Firebase.
- **הדומיין:** ‏`sudokufight.app` (סעיף 11א). הכתובת באפליקציה לא תלויה בשם האפליקציה ב־Fly.

### 11א. דומיין: sudokufight.app

משה קנה את `sudokufight.app` ב־Cloudflare ב־30.10.2026, ואישר להעביר אליו את הייצור (אפיון D128, ‏[DECISIONS-PENDING](DECISIONS-PENDING.md) 1.6). זו הכתובת באפליקציה (`EXPO_PUBLIC_SERVER_HOST` בפרופיל `production`, כבר ב־`apps/mobile/eas.json`), בקישורי החדרים ובחנויות.

- **השרת לא צריך שינוי:** הוא מגיש את `/r/<code>`, ‏`/legal/*`, ‏`/.well-known/assetlinks.json` ו־`/admin` בכל כתובת.
- **האפליקציה ב־Fly נשארת `sudoku-fight-prod`,** ולכן כל הפקודות עם `-a sudoku-fight-prod` נשארות. משתנות רק הכתובות הציבוריות.
- **‏`.app` עובד רק ב־HTTPS:** הדפדפנים לא פותחים אותו ב־http בכלל. לכן בודקים רק אחרי שהתעודה מוכנה (שלב 3).

1. **אחרי שהאפליקציה קיימת** (סעיף 1), ‏Claude או משה:
   ```
   fly certs add sudokufight.app -a sudoku-fight-prod
   ```
   ‏Fly מדפיס את הרשומות שצריך להוסיף: בדרך כלל `A` ו־`AAAA` לדומיין עצמו (`@`), ולפעמים גם `CNAME` ל־`_acme-challenge`. אם עוד אין לאפליקציה כתובות IP ו־Fly לא מציג `A` או `AAAA`, חוזרים לשלב הזה מיד אחרי הפריסה הראשונה (סעיף 5).
2. **משה, ב־Cloudflare:** הדומיין ← **DNS** ← **Records** ← **Add record**. כל רשומה בדיוק כמו ש־Fly הדפיס, עם **Proxy status כבוי** (ענן אפור, **DNS only**). עם ענן כתום Cloudflare עומד באמצע, ו־Fly לא מצליח להנפיק את התעודה.
3. בודקים שהתעודה הונפקה (בדרך כלל כמה דקות):
   ```
   fly certs check sudokufight.app -a sudoku-fight-prod
   ```
   ממשיכים רק כשכתוב שהתעודה הונפקה. ‏`fly certs show sudokufight.app -a sudoku-fight-prod` מציג את כל הפרטים.
4. בודקים בדפדפן (או ב־`curl.exe` ב־PowerShell):
   - https://sudokufight.app/health מחזיר `{"ok":true,…}`.
   - https://sudokufight.app/legal/privacy: מדיניות הפרטיות, בלי placeholder אדום ובלי פס "טיוטה".
   - https://sudokufight.app/r/123456: דף ההזמנה לחדר (אותו דף לכל קוד תקין, אפיון 5.4.5).
   - https://sudokufight.app/.well-known/assetlinks.json: ‏JSON עם טביעות האצבע. מחזיר 404 עד שמוגדר `ANDROID_APP_LINK_SHA256` (סעיף 4א).
5. **Firebase:** ‏Authentication ← **Settings** ← **Authorized domains** ← **Add domain**: ‏`sudokufight.app` (`docs/FIREBASE-SETUP.md` סעיף 9א). בלי זה הכניסה עם Google לאתר הניהול ב־`https://sudokufight.app/admin` נכשלת (`auth/unauthorized-domain`).

- **לפני הבנייה הראשונה לחנות:** כל הבדיקות בשלב 4 עוברות. האפליקציה מאמתת את הקישורים לחדרים מול `sudokufight.app`, ולא מול `fly.dev`.
- **המייל, ב־Cloudflare (משה; ‏Claude מנחה לפי צילום מסך):** ניתוב של `support@sudokufight.app` ל־Gmail של משה (Email Routing), ודומיין משלנו לשולח של המיילים מ־Firebase, עם רשומת SPF אחת שמאחדת את שניהם. הפירוט: `docs/handoff/2026-10-27/play-release/plan.md`, צעד 1ג.
- **המייל בדפים המשפטיים** (`LEGAL_CONTACT_EMAIL`) הוא היום המייל מההחלטה C2 (`docs/MOSHE-TODO.md`). מעבר ל־`support@sudokufight.app`, אחרי שהניתוב עובד, רק באישור של משה.

## 12. מה לא לעשות

- **לא** `fly scale count 2`, ולא `fly deploy` בלי `--ha=false`.
- **לא** `fly deploy` בלי `--config fly.production.toml` כשמתכוונים ל־Production: בלי הדגל הפריסה הולכת ל־Staging.
- **לא** להכניס סודות, `.env`, ‏keystore או קובצי Firebase לריפו. ה־`.dockerignore` כבר מוציא אותם מהאימג'.
- **לא** להעתיק הגדרות, מפתחות או קבצים מ־PureTrack או מכל פרויקט אחר.
- **לא** להריץ `npm run seed` (נתוני הדוגמה) מול מסד ה־Production. רק `db:seed-puzzles`.
