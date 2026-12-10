<?php
/**
 * 2026-12-09 — meslek grubu düzeltmesinin DAR yazma yüzeyi. Yalnız onaylı grup alanlarını (ücret `_mb_sector_slug`,
 * yeterlilik `mb_sektor` terimleri, sektör açıklama/ikon/görsel meta) ve bunların taban hash'ini (`_mb_last_applied_hash`)
 * yazar; her yazma katı readback ile doğrulanır. Başka hiçbir alan, durum veya yayın bilgisi yazılmaz.
 *
 * Üretim uygulaması: MaviBelge_Core_Import_WP_Group_Correction_Store. Testler sahte uygulama kullanır.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

interface MaviBelge_Core_Import_Group_Correction_Store {

	/**
	 * Ham `_mb_last_applied_hash` (normalize EDİLMEMİŞ; geri almada birebir geri yazılır).
	 *
	 * @param string $type sector|qualification|fee
	 * @param int    $id
	 * @return string|null Okunamazsa null.
	 */
	public function read_raw_hash( $type, $id );

	/** @return string|null Ücretin yayın işareti (`_mb_fee_publication_marker`); kayıt yoksa null. */
	public function read_fee_marker( $postId );

	/**
	 * Ücretin grubunu ve taban hash'ini yazar; `$marker` null değilse yayın işaretini de (yalnız bu araç tarafından
	 * yeniden bağlanan işaret). Katı readback.
	 *
	 * @return bool
	 */
	public function update_fee_group( $postId, $sectorSlug, $hash, $marker );

	/** Yeterliliğin `mb_sektor` terimlerini (tam küme) ve taban hash'ini yazar. Katı readback. @return bool */
	public function update_qualification_groups( $postId, array $termIds, $hash );

	/**
	 * Sektör teriminin YALNIZ verilen alanlarını (description|icon_key|image_attachment_id alt kümesi) ve taban hash'ini
	 * yazar. Katı readback. @return bool
	 */
	public function update_sector_fields( $termId, array $fields, $hash );

	/**
	 * Bu aracın oluşturduğu sektör terimini, YALNIZ hiçbir içeriğe bağlı değilse ve işareti `$sourceKey` ise siler
	 * (geri almanın oluşturmayı birebir geri çevirmesi). @return bool
	 */
	public function delete_created_sector_term( $termId, $sourceKey );

	/** @return array|null Son uygulamanın geri alma kaydı. */
	public function get_state();

	/** @param array|null $state null: kaydı kaldır. @return bool */
	public function put_state( $state );
}
