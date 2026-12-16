#!/usr/bin/env bash
# 2026-12-16 — tarifede olup meslek kaydı olmayan 19 meslek: GERÇEK katalogla, GERÇEK HTTP yönetici uçlarıyla (admin-ajax, gerçek çerez/nonce)
# önizleme (yazmaz) -> reddedilenler -> hata enjeksiyonu -> uygula (19 TASLAK) -> ikinci çalıştırma no-op -> yönetici düzenlemesinde
# geri alma reddi -> geri alma (birebir) -> yeniden uygulama -> Enerji meslekleri yayınlanınca ziyaretçi sayfası (önbellek açık).
# Parola OKUMAZ. Konteyner/volume SİLMEZ; fixture DB, /tmp verisi ve uploads/mbfx-catalog sonunda kaldırılır.
# Kullanım: tariff-occupations.sh <çıktı-dizini>
set -uo pipefail
OUT="$1"
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../../.." && pwd)"
export MSYS_NO_PATHCONV=1
WP=mbruntime6b2-wp-1
mkdir -p "$OUT"
cd "$HERE"
wpdb() { docker exec -u www-data "$WP" wp --path=/var/www/html --skip-themes --skip-plugins "$@"; }
fx() { docker exec -u www-data -e MB_FX_MANIFEST=/tmp/mbfx-tariffdata/content "$WP" wp --path=/var/www/html --require=/opt/mb-runtime/fixture-env.php "$@"; }
snapshot() {
	local d="$OUT/$1"
	mkdir -p "$d"
	wpdb eval-file /opt/mb-runtime/db-snapshot.php > "$d/db.txt"
	grep '^## TABLE' "$d/db.txt" > "$d/tables.txt"
	docker exec -u www-data "$WP" sh -c 'cd /var/www/html && find . -type f ! -path "./wp-content/debug.log" ! -path "./wp-content/mu-plugins/mu-fixture-http.php" ! -path "./wp-content/plugins/mavibelge-core/*" ! -path "./wp-content/themes/mavibelge/*" ! -path "./wp-content/uploads/mbfx-catalog/*" -print0 | sort -z | xargs -0 sha256sum' > "$d/files.txt"
	docker exec -u www-data "$WP" sh -c 'find wp-content/uploads -printf "%p %s %T@\n" 2>/dev/null | sort || echo "uploads yok"' > "$d/uploads.txt"
}
cleanup() {
	docker exec "$WP" sh -c 'rm -rf /tmp/mbfx-tariffdata; rm -f /tmp/mbfx-http-on /tmp/mbfx-cache-on /tmp/mbfx-https /tmp/mbfx-env-staging /tmp/mbfx-env-production /tmp/mbfx-imp-apply /tmp/mbfx-imp-admin /tmp/mbfx-imp-manifest /tmp/mbfx-mail.count /tmp/mb-cookies-*.json /var/www/html/wp-content/mu-plugins/mu-fixture-http.php; rm -rf /var/www/html/wp-content/uploads/mbfx-catalog; if [ -f /tmp/mbfx-formtmp-new ]; then rm -rf /var/www/html/wp-content/uploads/mavibelge-forms-tmp; rm -f /tmp/mbfx-formtmp-new; fi; if [ -f /tmp/mbfx-uploads-mtime ]; then touch -d "$(cat /tmp/mbfx-uploads-mtime)" /var/www/html/wp-content/uploads; rm -f /tmp/mbfx-uploads-mtime; fi' >/dev/null 2>&1
	wpdb eval-file /opt/mb-runtime/fixture-db.php drop >/dev/null 2>&1
	rm -rf "$OUT/state" "$OUT/tariffdata"
}
trap cleanup EXIT
docker exec -u www-data "$WP" sh -c 'rm -f /var/www/html/wp-content/debug.log'
snapshot snapA
wpdb eval-file /opt/mb-runtime/fixture-db.php drop >/dev/null 2>&1
wpdb eval-file /opt/mb-runtime/fixture-db.php clone | tail -1
docker exec "$WP" sh -c 'stat -c %y /var/www/html/wp-content/uploads > /tmp/mbfx-uploads-mtime; [ -d /var/www/html/wp-content/uploads/mavibelge-forms-tmp ] || touch /tmp/mbfx-formtmp-new; mkdir -p /var/www/html/wp-content/uploads/mbfx-catalog'
for f in "$REPO"/tanitim-site/assets/images/content/real-*.png; do docker cp "$(cygpath -m "$f")" "$WP":/var/www/html/wp-content/uploads/mbfx-catalog/ >/dev/null; done
rm -rf "$OUT/tariffdata" && mkdir -p "$OUT/tariffdata"
cp -r "$REPO/wordpress-site/data/content" "$OUT/tariffdata/content"
docker cp "$(cygpath -m "$OUT/tariffdata")" "$WP":/tmp/mbfx-tariffdata >/dev/null
docker exec "$WP" sh -c 'chown -R www-data:www-data /var/www/html/wp-content/uploads/mbfx-catalog /tmp/mbfx-tariffdata'
fx option update permalink_structure "/index.php/%postname%/" >/dev/null
fx --user=mbadmin eval-file /opt/mb-runtime/tariff-occupations-fixtures.php setup > "$OUT/setup.json" 2> "$OUT/setup.err"
echo "kurulum exit=$? :: $(tr -d '\n' < "$OUT/setup.json") hata=$(wc -l < "$OUT/setup.err")"
fx --user=mbadmin eval-file /opt/mb-runtime/make-cookies.php > "$OUT/cookies-roles.json" 2>/dev/null
mkdir -p "$OUT/state"
for u in mbadmin mbeditor mbsubscriber; do
	docker exec -u www-data "$WP" cat "/tmp/mb-cookies-$u.json" > "$OUT/state/cookies-$u.json"
	docker exec -u www-data "$WP" rm -f "/tmp/mb-cookies-$u.json"
done
docker cp scripts/mu-fixture-http.php "$WP":/var/www/html/wp-content/mu-plugins/mu-fixture-http.php >/dev/null
docker exec "$WP" sh -c 'chmod 644 /var/www/html/wp-content/mu-plugins/mu-fixture-http.php; : > /tmp/mbfx-mail.count; chmod 666 /tmp/mbfx-mail.count; touch /tmp/mbfx-http-on /tmp/mbfx-cache-on; chmod 644 /tmp/mbfx-http-on /tmp/mbfx-cache-on; printf "%s" /tmp/mbfx-tariffdata/content > /tmp/mbfx-imp-manifest; chmod 644 /tmp/mbfx-imp-manifest'
node tariff-occupations-test.js "$(cygpath -m "$OUT")" "$(cygpath -m "$REPO")" | tee "$OUT/tariff-occupations.txt" | grep -E "^FAIL|runtime testi"
RC=${PIPESTATUS[0]}
echo "tariff-occupations exit=$RC"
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
