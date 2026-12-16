<?php
/**
 * 2026-12-16 — tarifede olup meslek kaydı olmayan ücretler için DAR WordPress yüzeyi
 * (bkz. MaviBelge_Core_Import_Tariff_Occupations). Ücret kaydında yazılan TEK alan `_mb_qualification_id`'dir.
 *
 * Üretim uygulaması: MaviBelge_Core_Import_WP_Tariff_Occupation_Store. Testler sahte uygulama kullanır.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

interface MaviBelge_Core_Import_Tariff_Occupation_Store {

	/**
	 * Yayında + Kayıt Durumu Aktif + Bağlı Yeterlilik 0 olan ücretler, artan ID sırasıyla.
	 *
	 * @return array[]|null Öğe: id (int), name, level, sector_slug (string). Sorgu hatasında null.
	 */
	public function find_unlinked_fees();

	/** @return int|null `mb_sektor` terim kimliği; terim yoksa 0, sorgu hatasında null. */
	public function sector_term_id( $slug );

	/** @return int[]|null Aynı başlık ve seviyedeki (çöp hariç) `mb_yeterlilik` kayıtları. */
	public function find_qualifications( $title, $level );

	/**
	 * TASLAK `mb_yeterlilik` (başlık, seviye, sektör, Kayıt Durumu Aktif; MYK kodu BOŞ) oluşturur; katı readback.
	 *
	 * @return int|string Kayıt kimliği veya sabit hata kodu.
	 */
	public function create_draft_qualification( $title, $level, $sectorTermId );

	/** @return int|null Ücretin `_mb_qualification_id` değeri; ücret yoksa null. */
	public function fee_link( $feeId );

	/** Ücretin bağını YALNIZ şu anki değer $expected ise $qualificationId yapar; readback. @return bool */
	public function set_fee_link( $feeId, $expected, $qualificationId );

	/** @return string|null Yeterliliğin parmak izi (başlık, durum, içerik, tüm `_mb_` meta, sektör terimleri). */
	public function qualification_fingerprint( $postId );

	/** Bu aracın oluşturduğu yeterliliği kalıcı siler. @return bool */
	public function delete_qualification( $postId );

	/** @return array|null */
	public function get_state();

	/** @param array|null $state null = sil. @return bool */
	public function put_state( $state );
}
