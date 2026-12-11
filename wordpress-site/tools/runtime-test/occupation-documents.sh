#!/usr/bin/env bash
# 2026-12-10 — meslek PDF belgeleri: GERÇEK katalog + kurtarılmış GERÇEK 68 PDF ile aktarım ve ziyaretçi görünürlüğü.
# Silinebilir mbfx_ fixture DB'de: katalog aktarımı + yayın, önceden yüklenmiş aynı PDF (yeniden kullanım), genel doküman;
# GERÇEK HTTP yönetici uçlarıyla (admin-ajax, gerçek çerez/nonce) önizleme (yazmaz) -> engelli paket reddi -> uygula -> ikinci
# çalıştırma no-op -> yönetici düzenlemesi korunur / geri alma reddi -> yeni sürüm atlanır -> hata enjeksiyonu + dosya telafisi ->
# geri alma -> yeniden uygulama; meta kutusu korumaları; ziyaretçi (önbellek açık): taslak/pasif/süresi dolmuş/eksik dosya gizli,
# yanlış meslekte görünmez; gerçek Chrome (masaüstü + 375 px + klavye).
# PDF'ler depo DIŞINDAKİ kurtarma klasöründen okunur (MB_DOC_RECOVERY; yoksa FAIL — atlanmaz).
# Parola OKUMAZ. Konteyner/volume SİLMEZ; fixture DB, /tmp verisi ve uploads/mbfx-catalog sonunda kaldırılır.
# Kullanım: occupation-documents.sh <çıktı-dizini>
set -uo pipefail
OUT="$1"
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../../.." && pwd)"
RECOVERY="${MB_DOC_RECOVERY:-E:/PROJELER/MaviBelge-belge-kurtarma-20261210-200943}"
export MSYS_NO_PATHCONV=1
WP=mbruntime6b2-wp-1
mkdir -p "$OUT"
cd "$HERE"
wpdb() { docker exec -u www-data "$WP" wp --path=/var/www/html --skip-themes --skip-plugins "$@"; }
fx() { docker exec -u www-data -e MB_FX_MANIFEST=/tmp/mbfx-docdata/content "$WP" wp --path=/var/www/html --require=/opt/mb-runtime/fixture-env.php "$@"; }
snapshot() {
	local d="$OUT/$1"
	mkdir -p "$d"
	wpdb eval-file /opt/mb-runtime/db-snapshot.php > "$d/db.txt"
	grep '^## TABLE' "$d/db.txt" > "$d/tables.txt"
	docker exec -u www-data "$WP" sh -c 'cd /var/www/html && find . -type f ! -path "./wp-content/debug.log" ! -path "./wp-content/mu-plugins/mu-fixture-http.php" ! -path "./wp-content/plugins/mavibelge-core/*" ! -path "./wp-content/themes/mavibelge/*" ! -path "./wp-content/uploads/mbfx-catalog/*" -print0 | sort -z | xargs -0 sha256sum' > "$d/files.txt"
	docker exec -u www-data "$WP" sh -c 'find wp-content/uploads -printf "%p %s %T@\n" 2>/dev/null | sort || echo "uploads yok"' > "$d/uploads.txt"
}
cleanup() {
	docker exec "$WP" sh -c 'rm -rf /tmp/mbfx-docdata; rm -f /tmp/mbfx-http-on /tmp/mbfx-cache-on /tmp/mbfx-https /tmp/mbfx-env-staging /tmp/mbfx-env-production /tmp/mbfx-imp-apply /tmp/mbfx-imp-admin /tmp/mbfx-imp-manifest /tmp/mbfx-docs-uploads /tmp/mbfx-mail.count /tmp/mb-cookies-*.json /var/www/html/wp-content/mu-plugins/mu-fixture-http.php; rm -rf /var/www/html/wp-content/uploads/mbfx-catalog; if [ -f /tmp/mbfx-formtmp-new ]; then rm -rf /var/www/html/wp-content/uploads/mavibelge-forms-tmp; rm -f /tmp/mbfx-formtmp-new; fi; if [ -f /tmp/mbfx-uploads-mtime ]; then touch -d "$(cat /tmp/mbfx-uploads-mtime)" /var/www/html/wp-content/uploads; rm -f /tmp/mbfx-uploads-mtime; fi' >/dev/null 2>&1
	wpdb eval-file /opt/mb-runtime/fixture-db.php drop >/dev/null 2>&1
	rm -rf "$OUT/state" "$OUT/docdata"
}
trap cleanup EXIT
if [ ! -d "$RECOVERY/pdf" ]; then
	echo "FAIL  kurtarma klasörü yok ($RECOVERY/pdf) — gerçek PDF'ler olmadan bu kapı çalıştırılamaz (atlanmadı, başarısız sayıldı)"
	exit 1
fi
docker exec -u www-data "$WP" sh -c 'rm -f /var/www/html/wp-content/debug.log'
snapshot snapA
wpdb eval-file /opt/mb-runtime/fixture-db.php drop >/dev/null 2>&1
wpdb eval-file /opt/mb-runtime/fixture-db.php clone | tail -1
docker exec "$WP" sh -c 'stat -c %y /var/www/html/wp-content/uploads > /tmp/mbfx-uploads-mtime; [ -d /var/www/html/wp-content/uploads/mavibelge-forms-tmp ] || touch /tmp/mbfx-formtmp-new; mkdir -p /var/www/html/wp-content/uploads/mbfx-catalog/docs'
for f in "$REPO"/tanitim-site/assets/images/content/real-*.png; do docker cp "$(cygpath -m "$f")" "$WP":/var/www/html/wp-content/uploads/mbfx-catalog/ >/dev/null; done
# Veri dizini: gerçek data/content + gerçek belge manifesti + manifestteki 68 PDF (kurtarma klasöründen, özgün yolundan, SHA doğrulanarak).
rm -rf "$OUT/docdata" && mkdir -p "$OUT/docdata/documents/files"
cp -r "$REPO/wordpress-site/data/content" "$OUT/docdata/content"
cp "$REPO/wordpress-site/data/documents/occupation-documents.manifest.json" "$OUT/docdata/documents/"
node -e '
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const [man, rec, out] = process.argv.slice(1);
const m = JSON.parse(fs.readFileSync(man, "utf8"));
let n = 0;
for (const r of m.records) {
	const src = path.join(rec, "pdf", ...r.file.original_uploads_path.split("/"));
	const b = fs.readFileSync(src);
	if (b.length !== r.file.size || crypto.createHash("sha256").update(b).digest("hex") !== r.file.sha256) { console.log("FAIL  kurtarılan PDF manifestle eşleşmiyor: " + r.file.name); process.exit(1); }
	fs.writeFileSync(path.join(out, r.file.name), b, { flag: "wx" });
	n++;
}
console.log("paket dosyaları: " + n + " PDF (boyut + SHA-256 manifestle eşit)");
' "$(cygpath -m "$OUT/docdata/documents/occupation-documents.manifest.json")" "$RECOVERY" "$(cygpath -m "$OUT/docdata/documents/files")" || exit 1
docker cp "$(cygpath -m "$OUT/docdata")" "$WP":/tmp/mbfx-docdata >/dev/null
docker exec "$WP" sh -c 'chown -R www-data:www-data /var/www/html/wp-content/uploads/mbfx-catalog /tmp/mbfx-docdata'
fx option update permalink_structure "/index.php/%postname%/" >/dev/null
fx --user=mbadmin eval-file /opt/mb-runtime/occupation-documents-fixtures.php setup > "$OUT/setup.json" 2> "$OUT/setup.err"
echo "kurulum exit=$? :: $(tr -d '\n' < "$OUT/setup.json") hata=$(wc -l < "$OUT/setup.err")"
fx --user=mbadmin eval-file /opt/mb-runtime/make-cookies.php > "$OUT/cookies-roles.json" 2>/dev/null
mkdir -p "$OUT/state"
for u in mbadmin mbeditor mbsubscriber; do
	docker exec -u www-data "$WP" cat "/tmp/mb-cookies-$u.json" > "$OUT/state/cookies-$u.json"
	docker exec -u www-data "$WP" rm -f "/tmp/mb-cookies-$u.json"
done
docker cp scripts/mu-fixture-http.php "$WP":/var/www/html/wp-content/mu-plugins/mu-fixture-http.php >/dev/null
docker exec "$WP" sh -c 'chmod 644 /var/www/html/wp-content/mu-plugins/mu-fixture-http.php; : > /tmp/mbfx-mail.count; chmod 666 /tmp/mbfx-mail.count; touch /tmp/mbfx-http-on /tmp/mbfx-cache-on /tmp/mbfx-docs-uploads; chmod 644 /tmp/mbfx-http-on /tmp/mbfx-cache-on /tmp/mbfx-docs-uploads; printf "%s" /tmp/mbfx-docdata/content > /tmp/mbfx-imp-manifest; chmod 644 /tmp/mbfx-imp-manifest'
node occupation-documents-test.js "$(cygpath -m "$OUT")" "$(cygpath -m "$REPO")" | tee "$OUT/occupation-documents.txt" | grep -E "^FAIL|runtime testi"
RC=${PIPESTATUS[0]}
echo "occupation-documents exit=$RC"
trap - EXIT
cleanup
snapshot snapZ
echo "A->Z: db fark satırı=$(diff "$OUT/snapA/db.txt" "$OUT/snapZ/db.txt" | wc -l) tablo fark=$(diff "$OUT/snapA/tables.txt" "$OUT/snapZ/tables.txt" | wc -l) dosya fark=$(diff "$OUT/snapA/files.txt" "$OUT/snapZ/files.txt" | wc -l) uploads fark=$(diff "$OUT/snapA/uploads.txt" "$OUT/snapZ/uploads.txt" | wc -l)"
docker exec -u www-data "$WP" sh -c 'cat /var/www/html/wp-content/debug.log 2>/dev/null || true' > "$OUT/debug.log"
echo "debug.log: $(wc -l < "$OUT/debug.log") satır"
[ "$(wc -l < "$OUT/debug.log")" = "0" ] || { echo "FAIL  debug.log boş değil"; RC=1; }
[ "$(diff "$OUT/snapA/db.txt" "$OUT/snapZ/db.txt" | wc -l)" = "0" ] || { echo "FAIL  ana DB değişti"; RC=1; }
[ "$(diff "$OUT/snapA/uploads.txt" "$OUT/snapZ/uploads.txt" | wc -l)" = "0" ] || { echo "FAIL  uploads değişti"; RC=1; }
[ "$(diff "$OUT/snapA/files.txt" "$OUT/snapZ/files.txt" | wc -l)" = "0" ] || { echo "FAIL  dosyalar değişti"; RC=1; }
exit "$RC"
