#!/usr/bin/env bash
# 2026-12-09 — meslek grubu (fiyat tarifesi grubu) düzeltmesi: CANLIDAKİ GİBİ ESKİ VERİ üzerinde dar bakım aracı.
# Silinebilir mbfx_ fixture DB'de:
#   1) HEAD'deki 0.5.6 eklentisi (mbfx-core-056 kopyası) + HEAD'deki DÜZELTİLMEMİŞ data/content ile katalog aktarımı ve 103 ücretin
#      Faz 15 yayıncısıyla yayını (eski hash biçimleri ve eski yayın işaretleri gerçek 0.5.6 kodundan gelir); bir yönetici fiyat düzenlemesi;
#   2) 0.5.7'ye geçiş; GERÇEK HTTP yönetici uçlarıyla (admin-ajax, gerçek çerez/nonce) önizleme (yazmaz) -> uygula -> ikinci çalıştırma
#      no-op -> arada değişiklikle geri alma reddi -> geri alma (eski hâle birebir) -> yeniden uygulama; ziyaretçi sayfaları (önbellek açık),
#      Faz 16 başvuru ön seçimi ve gerçek Chrome (masaüstü + 375 px).
# Parola OKUMAZ (çerezler klonda üretilir, ekrana basılmaz). Konteyner/volume SİLMEZ; eklenti kopyası ve fixture DB sonunda kaldırılır.
# Kullanım: group-correction.sh <çıktı-dizini>
set -uo pipefail
OUT="$1"
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../../.." && pwd)"
export MSYS_NO_PATHCONV=1
WP=mbruntime6b2-wp-1
mkdir -p "$OUT"
cd "$HERE"
wpdb() { docker exec -u www-data "$WP" wp --path=/var/www/html --skip-themes --skip-plugins "$@"; }
fx() { docker exec -u www-data "$WP" wp --path=/var/www/html --require=/opt/mb-runtime/fixture-env.php "$@"; }
fxold() { docker exec -u www-data -e MB_FX_MANIFEST=/tmp/mbfx-gc-head-data "$WP" wp --path=/var/www/html --require=/opt/mb-runtime/fixture-env.php "$@"; }
snapshot() {
	local d="$OUT/$1"
	mkdir -p "$d"
	wpdb eval-file /opt/mb-runtime/db-snapshot.php > "$d/db.txt"
	grep '^## TABLE' "$d/db.txt" > "$d/tables.txt"
	docker exec -u www-data "$WP" sh -c 'cd /var/www/html && find . -type f ! -path "./wp-content/debug.log" ! -path "./wp-content/mu-plugins/mu-fixture-http.php" ! -path "./wp-content/plugins/mavibelge-core/*" ! -path "./wp-content/themes/mavibelge/*" ! -path "./wp-content/uploads/mbfx-catalog/*" ! -path "./wp-content/plugins/mbfx-core-056/*" -print0 | sort -z | xargs -0 sha256sum' > "$d/files.txt"
	docker exec -u www-data "$WP" sh -c 'find wp-content/uploads -printf "%p %s %T@\n" 2>/dev/null | sort || echo "uploads yok"' > "$d/uploads.txt"
}
cleanup() {
	docker exec "$WP" sh -c 'rm -rf /var/www/html/wp-content/plugins/mbfx-core-056 /tmp/mbfx-gc-head-data; rm -f /tmp/mbfx-http-on /tmp/mbfx-cache-on /tmp/mbfx-https /tmp/mbfx-env-staging /tmp/mbfx-env-production /tmp/mbfx-imp-apply /tmp/mbfx-imp-admin /tmp/mbfx-imp-manifest /tmp/mbfx-mail.count /tmp/mb-cookies-*.json /var/www/html/wp-content/mu-plugins/mu-fixture-http.php; rm -rf /var/www/html/wp-content/uploads/mbfx-catalog; if [ -f /tmp/mbfx-formtmp-new ]; then rm -rf /var/www/html/wp-content/uploads/mavibelge-forms-tmp; rm -f /tmp/mbfx-formtmp-new; fi; if [ -f /tmp/mbfx-uploads-mtime ]; then touch -d "$(cat /tmp/mbfx-uploads-mtime)" /var/www/html/wp-content/uploads; rm -f /tmp/mbfx-uploads-mtime; fi' >/dev/null 2>&1
	wpdb eval-file /opt/mb-runtime/fixture-db.php drop >/dev/null 2>&1
	rm -rf "$OUT/state" "$OUT/head"
}
trap cleanup EXIT
docker exec -u www-data "$WP" sh -c 'rm -f /var/www/html/wp-content/debug.log'
snapshot snapA
wpdb eval-file /opt/mb-runtime/fixture-db.php drop >/dev/null 2>&1
wpdb eval-file /opt/mb-runtime/fixture-db.php clone | tail -1
docker exec "$WP" sh -c 'stat -c %y /var/www/html/wp-content/uploads > /tmp/mbfx-uploads-mtime; [ -d /var/www/html/wp-content/uploads/mavibelge-forms-tmp ] || touch /tmp/mbfx-formtmp-new; mkdir -p /var/www/html/wp-content/uploads/mbfx-catalog'
for f in "$REPO"/tanitim-site/assets/images/content/real-*.png; do docker cp "$(cygpath -m "$f")" "$WP":/var/www/html/wp-content/uploads/mbfx-catalog/ >/dev/null; done
docker exec "$WP" sh -c 'chown -R www-data:www-data /var/www/html/wp-content/uploads/mbfx-catalog'
fx option update permalink_structure "/index.php/%postname%/" >/dev/null
# 0) Düzeltme ÖNCESİ commit'in (0.5.6) eklentisi + düzeltilmemiş data/content — git deposundan, LF (satır sonu dönüşümü YOK).
#    HEAD DEĞİL, sabit commit: PR #6 birleştikten sonra HEAD 0.5.7'dir. Varsayılan 46ec63d (main, PR #5 birleşimi = canlıdaki eski durum).
OLD_REF="${MB_GC_OLD_REF:-46ec63d3ad2fc3f535edb6547bd181e621e34407}"
rm -rf "$OUT/head" && mkdir -p "$OUT/head"
git -C "$(cygpath -m "$REPO")" -c core.autocrlf=false archive "$OLD_REF" wordpress-site/wp-content/plugins/mavibelge-core wordpress-site/data/content | tar -x -C "$OUT/head"
docker cp "$(cygpath -m "$OUT/head/wordpress-site/wp-content/plugins/mavibelge-core")" "$WP":/var/www/html/wp-content/plugins/mbfx-core-056 >/dev/null
docker cp "$(cygpath -m "$OUT/head/wordpress-site/data/content")" "$WP":/tmp/mbfx-gc-head-data >/dev/null
docker exec "$WP" sh -c 'chown -R www-data:www-data /var/www/html/wp-content/plugins/mbfx-core-056 /tmp/mbfx-gc-head-data'
echo "HEAD eklentisi: $(grep -m1 'Version:' "$OUT/head/wordpress-site/wp-content/plugins/mavibelge-core/mavibelge-core.php" | tr -d '\r')"
fx plugin deactivate mavibelge-core >/dev/null 2>&1
fx plugin activate mbfx-core-056 2>&1 | tail -1
[ -f "$OUT/head/wordpress-site/wp-content/plugins/mavibelge-core/mavibelge-core.php" ] || echo "FAIL  HEAD eklentisi çıkarılamadı"
grep -q '^ \* Version: *0\.5\.6' "$OUT/head/wordpress-site/wp-content/plugins/mavibelge-core/mavibelge-core.php" || echo "FAIL  eski durum commit'i ($OLD_REF) 0.5.6 eklentisi değil"
# 1) ESKİ CANLI DURUM (0.5.6): aktarım + yayın + yönetici düzenlemesi
fxold --user=mbadmin eval-file /opt/mb-runtime/group-correction-fixtures.php old > "$OUT/old.json" 2> "$OUT/old.err"
echo "eski durum fixture exit=$? :: $(tr -d '\n' < "$OUT/old.json") hata=$(wc -l < "$OUT/old.err")"
# 2) 0.5.7'ye geçiş (yalnız eklenti kodu değişir; veri aynı)
fx plugin deactivate mbfx-core-056 >/dev/null 2>&1
fx plugin activate mavibelge-core 2>&1 | tail -1
docker exec "$WP" sh -c 'rm -rf /var/www/html/wp-content/plugins/mbfx-core-056'
fx --user=mbadmin eval-file /opt/mb-runtime/make-cookies.php > "$OUT/cookies-roles.json" 2>/dev/null
mkdir -p "$OUT/state"
for u in mbadmin mbeditor mbsubscriber; do
	docker exec -u www-data "$WP" cat "/tmp/mb-cookies-$u.json" > "$OUT/state/cookies-$u.json"
	docker exec -u www-data "$WP" rm -f "/tmp/mb-cookies-$u.json"
done
docker cp scripts/mu-fixture-http.php "$WP":/var/www/html/wp-content/mu-plugins/mu-fixture-http.php >/dev/null
docker exec "$WP" sh -c 'chmod 644 /var/www/html/wp-content/mu-plugins/mu-fixture-http.php; : > /tmp/mbfx-mail.count; chmod 666 /tmp/mbfx-mail.count; touch /tmp/mbfx-http-on /tmp/mbfx-cache-on; chmod 644 /tmp/mbfx-http-on /tmp/mbfx-cache-on; printf "%s" /var/www/html/data/content > /tmp/mbfx-imp-manifest; chmod 644 /tmp/mbfx-imp-manifest'
# 3) HTTP yönetici + ziyaretçi + Chrome testleri
node group-correction-test.js "$(cygpath -m "$OUT")" "$(cygpath -m "$REPO")" | tee "$OUT/group-correction.txt" | grep -E "^FAIL|runtime testi"
echo "group-correction exit=${PIPESTATUS[0]}"
trap - EXIT
cleanup
snapshot snapZ
echo "A->Z: db fark satırı=$(diff "$OUT/snapA/db.txt" "$OUT/snapZ/db.txt" | wc -l) tablo fark=$(diff "$OUT/snapA/tables.txt" "$OUT/snapZ/tables.txt" | wc -l) dosya fark=$(diff "$OUT/snapA/files.txt" "$OUT/snapZ/files.txt" | wc -l) uploads fark=$(diff "$OUT/snapA/uploads.txt" "$OUT/snapZ/uploads.txt" | wc -l)"
docker exec -u www-data "$WP" sh -c 'cat /var/www/html/wp-content/debug.log 2>/dev/null || true' > "$OUT/debug.log"
echo "debug.log: $(wc -l < "$OUT/debug.log") satır"
[ "$(wc -l < "$OUT/debug.log")" = "0" ] || echo "FAIL  debug.log boş değil"
[ "$(diff "$OUT/snapA/db.txt" "$OUT/snapZ/db.txt" | wc -l)" = "0" ] || echo "FAIL  ana DB değişti"
[ "$(diff "$OUT/snapA/uploads.txt" "$OUT/snapZ/uploads.txt" | wc -l)" = "0" ] || echo "FAIL  uploads değişti"
[ "$(diff "$OUT/snapA/files.txt" "$OUT/snapZ/files.txt" | wc -l)" = "0" ] || echo "FAIL  dosyalar değişti"
