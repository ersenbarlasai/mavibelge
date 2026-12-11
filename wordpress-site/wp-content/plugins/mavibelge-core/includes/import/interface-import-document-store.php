<?php
/**
 * 2026-12-10 — meslek PDF belgeleri aktarımının DAR WordPress yüzeyi (bkz. MaviBelge_Core_Import_Document_Import).
 *
 * Yalnız şunları yapar: kaynak anahtarıyla kayıt bulma, SHA-256 ile mevcut PDF ekini bulma, paket dosyasından YENİ PDF eki
 * oluşturma (yan etki günlüğüyle), TASLAK `mb_dokuman` oluşturma, bu aktarımın oluşturduğu kaydı/eki geri almada silme ve
 * geri alma durumunu saklama. Var olan hiçbir kayıt/ek GÜNCELLENMEZ; önceden var olan veya paylaşılan medya silinmez.
 *
 * Üretim uygulaması: MaviBelge_Core_Import_WP_Document_Store. Testler sahte uygulama kullanır.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

interface MaviBelge_Core_Import_Document_Store {

	/**
	 * `_mb_import_source_key` işaretiyle kayıtlar (çöp kutusu hariç her durum).
	 *
	 * @param string $postType mb_yeterlilik|mb_ucret|mb_dokuman
	 * @return int[]|null Sorgu hatasında null.
	 */
	public function find_ids_by_source_key( $postType, $sourceKey );

	/** @return array|null Kaydın özeti: post_type, status, title, import_sha256 (dokümanda), qualification_id (ücrette). */
	public function summary( $postId );

	/** @return int[]|null Aynı başlıklı (çöp hariç) `mb_dokuman` kayıtları. */
	public function find_documents_by_title( $title );

	/** @return int[]|null İçeriği (diskteki dosyanın SHA-256'sı) birebir eşit PDF ekleri; artan ID sırası. */
	public function find_pdf_attachments_by_sha( $sha256, $size );

	/** @return string|null Dokümanın parmak izi (başlık, durum, içerik, tüm `_mb_` meta, kategori terimleri). */
	public function document_fingerprint( $postId );

	/** @return int|null Bu eki `_mb_attachment_id` ile kullanan doküman sayısı (her durum). */
	public function attachment_reference_count( $attachmentId );

	/**
	 * Paket dosyasından YENİ PDF eki (uploads'a kopya + SHA doğrulaması + yan etki günlüğü).
	 *
	 * @return int|string Ek kimliği veya sabit hata kodu.
	 */
	public function create_pdf_attachment( $sourcePath, $fileName, $sha256, $title );

	/**
	 * TASLAK doküman oluşturur ve alanları yazar; katı readback.
	 *
	 * @param array $fields title, attachment_id, document_type, document_number, version, scope_note, qualification_ids[],
	 *                      fee_ids[], source_key, sha256, import_version
	 * @return int|string Kayıt kimliği veya sabit hata kodu.
	 */
	public function create_document( array $fields );

	/** Bu aktarımın oluşturduğu dokümanı kalıcı siler. @return bool */
	public function delete_document( $postId );

	/** Bu aktarımın oluşturduğu eki (dosyasıyla) siler; YALNIZ SHA işareti eşit ve hiçbir dokümana bağlı değilse. @return bool */
	public function delete_created_attachment( $attachmentId, $sha256 );

	/** @return bool */
	public function begin_side_effect_scope();

	/** @return bool */
	public function commit_side_effect_scope();

	/** @return array{ok: bool, removed: int, error: string|null} */
	public function compensate_side_effect_scope( $dbRolledBack );

	/** @return array|null */
	public function get_state();

	/** @param array|null $state @return bool */
	public function put_state( $state );
}
