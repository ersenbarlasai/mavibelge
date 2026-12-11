<?php
/**
 * 2026-12-10 — meslek PDF belgeleri aktarımının WordPress yüzeyi (bkz. MaviBelge_Core_Import_Document_Store).
 *
 * Var olan hiçbir yazı/ek GÜNCELLENMEZ. Oluşturulan: TASLAK `mb_dokuman` + (gerekirse) PDF eki. Ek dosyası uploads'a kopyalanır,
 * SHA-256'sı yeniden doğrulanır ve yan etki günlüğüne yazılır; batch hatasında yalnız bu çalıştırmanın kopyaladığı, artık hiçbir
 * ekin işaret etmediği dosya silinir. Geri almada ek YALNIZ SHA işareti eşitse ve hiçbir doküman kullanmıyorsa silinir.
 * Geri alma durumu tek bir autoload=no option'dadır (yalnız kimlik, SHA ve parmak izi; kişisel veri yok).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class MaviBelge_Core_Import_WP_Document_Store implements MaviBelge_Core_Import_Document_Store {

	const STATE_OPTION     = 'mavibelge_core_document_import_state';
	const SOURCE_META      = '_mb_import_source_key';
	const DOC_SHA_META     = '_mb_import_document_sha256';
	const DOC_VERSION_META = '_mb_import_document_version';
	/** Ekin içerik anahtarı (dosya SHA-256'sı); yeniden kullanım ve güvenli silme bununla doğrulanır. */
	const ATTACHMENT_SHA_META = '_mb_document_sha256';
	const POST_TYPES          = array( 'mb_yeterlilik', 'mb_ucret', 'mb_dokuman' );
	const LIVE_STATUSES       = array( 'publish', 'draft', 'pending', 'private', 'future' );
	const JOURNAL_NAME_RE     = '/^[A-Za-z0-9][A-Za-z0-9._-]{0,190}\.pdf\z/';
	const MAX_PDF_SCAN        = 2000;

	/** @var array|null Açık yan etki kapsamının günlüğü (null = kapsam yok). */
	private $journal = null;

	public function find_ids_by_source_key( $postType, $sourceKey ) {
		if ( ! in_array( $postType, self::POST_TYPES, true ) || ! is_string( $sourceKey ) || '' === $sourceKey ) {
			return null;
		}
		$ids = get_posts(
			array(
				'post_type'        => $postType,
				'post_status'      => self::LIVE_STATUSES,
				'fields'           => 'ids',
				'meta_key'         => self::SOURCE_META,
				'meta_value'       => $sourceKey,
				'posts_per_page'   => 5,
				'no_found_rows'    => true,
				'orderby'          => 'ID',
				'order'            => 'ASC',
				'suppress_filters' => true,
			)
		);
		if ( ! is_array( $ids ) ) {
			return null;
		}
		$out = array();
		foreach ( $ids as $id ) {
			if ( ! is_int( $id ) || $id <= 0 || get_post_meta( $id, self::SOURCE_META, true ) !== $sourceKey ) {
				return null; // Gevşek meta eşleşmesi (tür dönüşümü vb.): güvenle çözülemedi.
			}
			$out[] = $id;
		}
		return $out;
	}

	public function summary( $postId ) {
		$post = is_int( $postId ) && $postId > 0 ? get_post( $postId ) : null;
		if ( ! ( $post instanceof WP_Post ) || ! in_array( $post->post_type, self::POST_TYPES, true ) || 'trash' === $post->post_status ) {
			return null;
		}
		return array(
			'post_type'        => $post->post_type,
			'status'           => $post->post_status,
			'title'            => (string) $post->post_title,
			'import_sha256'    => 'mb_dokuman' === $post->post_type ? (string) get_post_meta( $postId, self::DOC_SHA_META, true ) : null,
			'qualification_id' => 'mb_ucret' === $post->post_type ? (int) get_post_meta( $postId, '_mb_qualification_id', true ) : null,
		);
	}

	public function find_documents_by_title( $title ) {
		if ( ! is_string( $title ) || '' === $title ) {
			return null;
		}
		global $wpdb;
		$ids = $wpdb->get_col( $wpdb->prepare( "SELECT ID FROM {$wpdb->posts} WHERE post_type = 'mb_dokuman' AND post_status NOT IN ('trash','auto-draft','inherit') AND post_title = %s ORDER BY ID ASC LIMIT 5", $title ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
		if ( ! is_array( $ids ) ) {
			return null;
		}
		return array_map( 'intval', $ids );
	}

	public function find_pdf_attachments_by_sha( $sha256, $size ) {
		if ( ! is_string( $sha256 ) || 1 !== preg_match( '/^[0-9a-f]{64}\z/', $sha256 ) || ! is_int( $size ) || $size <= 0 ) {
			return null;
		}
		// 1) İşaretli ekler (bu aracın veya önceki aktarımın oluşturduğu); 2) işaretsiz PDF ekleri (yöneticinin yüklediği aynı
		// dosya): boyut eşitse içerik özeti hesaplanır. Her durumda diskteki dosyanın SHA-256'sı birebir eşit olmalıdır.
		$ids = get_posts(
			array(
				'post_type'        => 'attachment',
				'post_status'      => array( 'inherit', 'private' ),
				'post_mime_type'   => 'application/pdf',
				'fields'           => 'ids',
				'posts_per_page'   => self::MAX_PDF_SCAN,
				'no_found_rows'    => true,
				'orderby'          => 'ID',
				'order'            => 'ASC',
				'suppress_filters' => true,
			)
		);
		if ( ! is_array( $ids ) ) {
			return null;
		}
		$out = array();
		foreach ( $ids as $id ) {
			$path = get_attached_file( (int) $id );
			if ( ! is_string( $path ) || ! is_file( $path ) || is_link( $path ) || ! is_readable( $path ) || filesize( $path ) !== $size ) {
				continue;
			}
			if ( @hash_file( 'sha256', $path ) === $sha256 ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
				$out[] = (int) $id;
			}
		}
		return $out;
	}

	public function document_fingerprint( $postId ) {
		$post = is_int( $postId ) && $postId > 0 ? get_post( $postId ) : null;
		if ( ! ( $post instanceof WP_Post ) || 'mb_dokuman' !== $post->post_type ) {
			return null;
		}
		$meta = array();
		foreach ( get_post_meta( $postId ) as $key => $values ) {
			if ( 0 === strpos( (string) $key, '_mb_' ) ) {
				$meta[ (string) $key ] = array_map( 'strval', (array) $values );
			}
		}
		ksort( $meta, SORT_STRING );
		$terms = taxonomy_exists( 'mb_dokuman_kategori' ) ? wp_get_object_terms( $postId, 'mb_dokuman_kategori', array( 'fields' => 'ids' ) ) : array();
		if ( is_wp_error( $terms ) ) {
			return null;
		}
		$terms = array_map( 'intval', $terms );
		sort( $terms );
		return hash( 'sha256', wp_json_encode( array( $post->post_title, $post->post_status, $post->post_content, $post->post_excerpt, $post->post_name, $post->post_password, $meta, $terms ) ) );
	}

	public function attachment_reference_count( $attachmentId ) {
		if ( ! is_int( $attachmentId ) || $attachmentId <= 0 ) {
			return null;
		}
		$ids = get_posts(
			array(
				'post_type'        => 'mb_dokuman',
				'post_status'      => 'any',
				'fields'           => 'ids',
				'meta_key'         => '_mb_attachment_id',
				'meta_value'       => (string) $attachmentId,
				'posts_per_page'   => 50,
				'no_found_rows'    => true,
				'suppress_filters' => true,
			)
		);
		return is_array( $ids ) ? count( $ids ) : null;
	}

	public function create_pdf_attachment( $sourcePath, $fileName, $sha256, $title ) {
		if ( ! is_string( $fileName ) || 1 !== preg_match( self::JOURNAL_NAME_RE, $fileName ) || ! is_string( $sha256 ) || 1 !== preg_match( '/^[0-9a-f]{64}\z/', $sha256 ) ) {
			return 'attachment_input_invalid';
		}
		if ( ! is_string( $sourcePath ) || ! is_file( $sourcePath ) || @hash_file( 'sha256', $sourcePath ) !== $sha256 ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
			return 'package_file_changed';
		}
		$upload = wp_upload_dir();
		if ( ! is_array( $upload ) || ! empty( $upload['error'] ) || ! isset( $upload['path'], $upload['subdir'] ) ) {
			return 'uploads_unavailable';
		}
		if ( ! wp_mkdir_p( $upload['path'] ) ) {
			return 'uploads_unavailable';
		}
		$name = wp_unique_filename( $upload['path'], $fileName );
		if ( 1 !== preg_match( self::JOURNAL_NAME_RE, $name ) ) {
			return 'attachment_name_invalid';
		}
		$dest = rtrim( $upload['path'], '/\\' ) . '/' . $name;
		if ( file_exists( $dest ) || ! @copy( $sourcePath, $dest ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
			return 'attachment_copy_failed';
		}
		$key = $this->journal_add( $dest, $name );
		if ( @hash_file( 'sha256', $dest ) !== $sha256 ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
			if ( $this->remove_file( $dest ) ) {
				$this->journal_forget( $key );
			}
			return 'attachment_copy_mismatch';
		}
		$id = wp_insert_attachment(
			wp_slash(
				array(
					'post_mime_type' => 'application/pdf',
					'post_title'     => $title,
					'post_content'   => '',
					'post_status'    => 'inherit',
				)
			),
			$dest,
			0,
			true
		);
		if ( is_wp_error( $id ) || ! is_int( $id ) || $id <= 0 ) {
			if ( $this->remove_file( $dest ) ) {
				$this->journal_forget( $key );
			}
			return 'attachment_insert_failed';
		}
		$this->journal_attach( $key, $id );
		update_attached_file( $id, $dest );
		wp_update_attachment_metadata( $id, array( 'file' => ltrim( $upload['subdir'], '/' ) . '/' . $name, 'filesize' => (int) filesize( $dest ) ) );
		update_post_meta( $id, self::ATTACHMENT_SHA_META, $sha256 );
		clean_post_cache( $id );
		if ( 'application/pdf' !== get_post_mime_type( $id ) || get_post_meta( $id, self::ATTACHMENT_SHA_META, true ) !== $sha256 || @hash_file( 'sha256', (string) get_attached_file( $id ) ) !== $sha256 ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
			return 'attachment_readback_failed';
		}
		return $id;
	}

	public function create_document( array $fields ) {
		$id = wp_insert_post(
			wp_slash(
				array(
					'post_type'    => 'mb_dokuman',
					'post_status'  => 'draft',
					'post_title'   => $fields['title'],
					'post_content' => '',
				)
			),
			true
		);
		if ( is_wp_error( $id ) || ! is_int( $id ) || $id <= 0 ) {
			return 'document_insert_failed';
		}
		$meta = array(
			'_mb_attachment_id'             => (int) $fields['attachment_id'],
			'_mb_document_type'             => $fields['document_type'],
			'_mb_document_number'           => $fields['document_number'],
			'_mb_document_version'          => $fields['version'],
			'_mb_scope_note'                => $fields['scope_note'],
			'_mb_record_status'             => 'active',
			'_mb_related_qualification_ids' => array_map( 'intval', $fields['qualification_ids'] ),
			'_mb_related_fee_ids'           => array_map( 'intval', $fields['fee_ids'] ),
			self::SOURCE_META               => $fields['source_key'],
			self::DOC_SHA_META              => $fields['sha256'],
			self::DOC_VERSION_META          => $fields['import_version'],
		);
		foreach ( $meta as $key => $value ) {
			if ( '' === $value || array() === $value ) {
				continue; // Boş alan yazılmaz (uydurma/boş değer yok).
			}
			update_post_meta( $id, $key, is_array( $value ) ? $value : wp_slash( $value ) );
		}
		clean_post_cache( $id );
		foreach ( $meta as $key => $value ) {
			if ( '' === $value || array() === $value ) {
				if ( metadata_exists( 'post', $id, $key ) ) {
					return 'document_readback_failed';
				}
				continue;
			}
			$stored = get_post_meta( $id, $key, true );
			if ( is_array( $value ) ? ( ! is_array( $stored ) || array_map( 'intval', $stored ) !== $value ) : (string) $stored !== (string) $value ) {
				return 'document_readback_failed';
			}
		}
		return $id;
	}

	public function delete_document( $postId ) {
		$post = is_int( $postId ) && $postId > 0 ? get_post( $postId ) : null;
		if ( ! ( $post instanceof WP_Post ) || 'mb_dokuman' !== $post->post_type ) {
			return false;
		}
		$deleted = wp_delete_post( $postId, true );
		clean_post_cache( $postId );
		return false !== $deleted && null !== $deleted && ! ( get_post( $postId ) instanceof WP_Post );
	}

	public function delete_created_attachment( $attachmentId, $sha256 ) {
		$post = is_int( $attachmentId ) && $attachmentId > 0 ? get_post( $attachmentId ) : null;
		if ( ! ( $post instanceof WP_Post ) || 'attachment' !== $post->post_type || get_post_meta( $attachmentId, self::ATTACHMENT_SHA_META, true ) !== $sha256 || 0 !== $this->attachment_reference_count( $attachmentId ) ) {
			return false;
		}
		$deleted = wp_delete_attachment( $attachmentId, true );
		clean_post_cache( $attachmentId );
		return false !== $deleted && null !== $deleted && ! ( get_post( $attachmentId ) instanceof WP_Post );
	}

	/* ------------------------------------------------------------- yan etki günlüğü (Faz 12c deseni) */

	public function begin_side_effect_scope() {
		if ( null !== $this->journal ) {
			return false;
		}
		$this->journal = array();
		return true;
	}

	public function commit_side_effect_scope() {
		$this->journal = null;
		return true;
	}

	public function compensate_side_effect_scope( $dbRolledBack ) {
		$journal       = $this->journal;
		$this->journal = null;
		if ( ! is_array( $journal ) || array() === $journal ) {
			return array( 'ok' => true, 'removed' => 0, 'error' => null );
		}
		if ( true !== $dbRolledBack ) {
			return array( 'ok' => false, 'removed' => 0, 'error' => 'compensation_skipped_db_rollback_failed' );
		}
		$removed = 0;
		$error   = null;
		foreach ( $journal as $entry ) {
			$code = $this->compensate_entry( $entry );
			if ( null === $code ) {
				++$removed;
			} elseif ( null === $error ) {
				$error = $code;
			}
		}
		return array( 'ok' => null === $error, 'removed' => $removed, 'error' => $error );
	}

	private function journal_add( $file, $name ) {
		if ( null === $this->journal ) {
			return null;
		}
		$this->journal[] = array( 'file' => $file, 'name' => $name, 'attachment_id' => null );
		return count( $this->journal ) - 1;
	}

	private function journal_attach( $key, $attachmentId ) {
		if ( null !== $key && isset( $this->journal[ $key ] ) ) {
			$this->journal[ $key ]['attachment_id'] = $attachmentId;
		}
	}

	private function journal_forget( $key ) {
		if ( null !== $key && isset( $this->journal[ $key ] ) ) {
			unset( $this->journal[ $key ] );
		}
	}

	/** Dosya silme (testlerde hata enjeksiyonu için geçersiz kılınabilir). */
	protected function remove_file( $path ) {
		return @unlink( $path ) || ! file_exists( $path ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
	}

	/** @return string|null Hata kodu; null = dosya doğrulanıp silindi (veya zaten yok). */
	private function compensate_entry( array $entry ) {
		$name = isset( $entry['name'] ) ? $entry['name'] : '';
		$file = isset( $entry['file'] ) ? $entry['file'] : '';
		if ( ! is_string( $name ) || 1 !== preg_match( self::JOURNAL_NAME_RE, $name ) || ! is_string( $file ) ) {
			return 'side_effect_path_rejected';
		}
		$upload = wp_upload_dir();
		$base   = is_array( $upload ) && isset( $upload['basedir'] ) ? realpath( $upload['basedir'] ) : false;
		if ( ! file_exists( $file ) ) {
			return null;
		}
		$dir   = realpath( dirname( $file ) );
		$baseN = false === $base ? '' : rtrim( str_replace( '\\', '/', $base ), '/' ) . '/';
		if ( false === $base || false === $dir || is_link( $file ) || ! is_file( $file ) || 0 !== strpos( rtrim( str_replace( '\\', '/', $dir ), '/' ) . '/', $baseN ) ) {
			return 'side_effect_path_rejected';
		}
		if ( str_replace( '\\', '/', (string) realpath( $file ) ) !== rtrim( str_replace( '\\', '/', $dir ), '/' ) . '/' . $name ) {
			return 'side_effect_path_rejected';
		}
		$id = isset( $entry['attachment_id'] ) ? (int) $entry['attachment_id'] : 0;
		if ( $id > 0 ) {
			clean_post_cache( $id );
			if ( get_post( $id ) instanceof WP_Post ) {
				return 'side_effect_attachment_still_present';
			}
		}
		$relative = ltrim( substr( str_replace( '\\', '/', $file ), strlen( rtrim( str_replace( '\\', '/', $base ), '/' ) ) ), '/' );
		$refs     = get_posts(
			array(
				'post_type'        => 'attachment',
				'post_status'      => 'any',
				'fields'           => 'ids',
				'meta_key'         => '_wp_attached_file',
				'meta_value'       => $relative,
				'posts_per_page'   => 1,
				'no_found_rows'    => true,
				'suppress_filters' => true,
			)
		);
		if ( ! is_array( $refs ) || array() !== $refs ) {
			return 'side_effect_file_referenced';
		}
		return $this->remove_file( $file ) ? null : 'side_effect_cleanup_failed';
	}

	/* ------------------------------------------------------------- durum */

	public function get_state() {
		$state = get_option( self::STATE_OPTION, null );
		return is_array( $state ) ? $state : null;
	}

	public function put_state( $state ) {
		if ( null === $state ) {
			delete_option( self::STATE_OPTION );
			return null === get_option( self::STATE_OPTION, null );
		}
		if ( ! is_array( $state ) ) {
			return false;
		}
		update_option( self::STATE_OPTION, $state, false );
		return get_option( self::STATE_OPTION, null ) === $state;
	}
}
