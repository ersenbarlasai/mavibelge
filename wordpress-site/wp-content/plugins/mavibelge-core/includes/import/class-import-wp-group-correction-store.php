<?php
/**
 * 2026-12-09 — meslek grubu düzeltmesinin WordPress yazma yüzeyi (bkz. MaviBelge_Core_Import_Group_Correction_Store).
 *
 * Yalnız şunları yazar: ücret `_mb_sector_slug` (+ yeniden bağlanan `_mb_fee_publication_marker`), yeterlilik `mb_sektor`
 * terim kümesi, sektör terim açıklaması / `_mb_icon_key` / `_mb_image_attachment_id`, ve her kaydın `_mb_last_applied_hash`'i.
 * post_status, `_mb_record_status`, başlık, fiyat, seçenek, düzey, kod: DOKUNULMAZ. Her yazma katı readback ile doğrulanır.
 * Geri alma durumu tek bir autoload=no option'dadır (kişisel veri yok: yalnız kimlik, alan değeri ve hash).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class MaviBelge_Core_Import_WP_Group_Correction_Store implements MaviBelge_Core_Import_Group_Correction_Store {

	const STATE_OPTION = 'mavibelge_core_group_correction_state';
	const HASH_META    = '_mb_last_applied_hash';
	const MARKER_META  = '_mb_fee_publication_marker';
	const SECTOR_META  = '_mb_sector_slug';

	const SECTOR_FIELD_META = array(
		'icon_key'            => '_mb_icon_key',
		'image_attachment_id' => '_mb_image_attachment_id',
	);

	public function read_raw_hash( $type, $id ) {
		if ( ! is_int( $id ) || $id <= 0 ) {
			return null;
		}
		if ( 'sector' === $type ) {
			if ( ! ( get_term( $id, MaviBelge_Core_Taxonomies::SECTOR_TAXONOMY ) instanceof WP_Term ) ) {
				return null;
			}
			$raw = get_term_meta( $id, self::HASH_META, true );
		} elseif ( 'qualification' === $type || 'fee' === $type ) {
			$post = get_post( $id );
			if ( ! ( $post instanceof WP_Post ) || $post->post_type !== ( 'fee' === $type ? 'mb_ucret' : 'mb_yeterlilik' ) ) {
				return null;
			}
			$raw = get_post_meta( $id, self::HASH_META, true );
		} else {
			return null;
		}
		return is_string( $raw ) ? $raw : null;
	}

	public function read_fee_marker( $postId ) {
		$post = is_int( $postId ) && $postId > 0 ? get_post( $postId ) : null;
		if ( ! ( $post instanceof WP_Post ) || 'mb_ucret' !== $post->post_type ) {
			return null;
		}
		$marker = get_post_meta( $postId, self::MARKER_META, true );
		return is_string( $marker ) ? $marker : null;
	}

	public function update_fee_group( $postId, $sectorSlug, $hash, $marker ) {
		if ( null === $this->read_fee_marker( $postId ) || ! is_string( $sectorSlug ) || '' === $sectorSlug || ! is_string( $hash ) ) {
			return false;
		}
		update_post_meta( $postId, self::SECTOR_META, wp_slash( $sectorSlug ) );
		$this->write_post_hash( $postId, $hash );
		if ( null !== $marker ) {
			if ( ! is_string( $marker ) ) {
				return false;
			}
			if ( '' === $marker ) {
				delete_post_meta( $postId, self::MARKER_META );
			} else {
				update_post_meta( $postId, self::MARKER_META, $marker );
			}
		}
		clean_post_cache( $postId );
		if ( get_post_meta( $postId, self::SECTOR_META, true ) !== $sectorSlug || get_post_meta( $postId, self::HASH_META, true ) !== $hash ) {
			return false;
		}
		return null === $marker || get_post_meta( $postId, self::MARKER_META, true ) === $marker;
	}

	public function update_qualification_groups( $postId, array $termIds, $hash ) {
		$post = is_int( $postId ) && $postId > 0 ? get_post( $postId ) : null;
		if ( ! ( $post instanceof WP_Post ) || 'mb_yeterlilik' !== $post->post_type || ! is_string( $hash ) || array() === $termIds ) {
			return false;
		}
		foreach ( $termIds as $id ) {
			if ( ! is_int( $id ) || $id <= 0 || ! ( get_term( $id, MaviBelge_Core_Taxonomies::SECTOR_TAXONOMY ) instanceof WP_Term ) ) {
				return false;
			}
		}
		$set = wp_set_object_terms( $postId, array_values( $termIds ), MaviBelge_Core_Taxonomies::SECTOR_TAXONOMY, false );
		if ( is_wp_error( $set ) ) {
			return false;
		}
		$this->write_post_hash( $postId, $hash );
		clean_post_cache( $postId );
		$now = wp_get_object_terms( $postId, MaviBelge_Core_Taxonomies::SECTOR_TAXONOMY, array( 'fields' => 'ids' ) );
		if ( is_wp_error( $now ) ) {
			return false;
		}
		$now  = array_map( 'intval', $now );
		$want = array_values( $termIds );
		sort( $now, SORT_NUMERIC );
		sort( $want, SORT_NUMERIC );
		return $now === $want && get_post_meta( $postId, self::HASH_META, true ) === $hash;
	}

	public function update_sector_fields( $termId, array $fields, $hash ) {
		if ( ! is_int( $termId ) || $termId <= 0 || ! ( get_term( $termId, MaviBelge_Core_Taxonomies::SECTOR_TAXONOMY ) instanceof WP_Term ) || ! is_string( $hash ) || array() === $fields ) {
			return false;
		}
		foreach ( $fields as $field => $value ) {
			if ( 'description' !== $field && ! isset( self::SECTOR_FIELD_META[ $field ] ) ) {
				return false;
			}
		}
		if ( array_key_exists( 'description', $fields ) ) {
			if ( ! is_string( $fields['description'] ) ) {
				return false;
			}
			$res = wp_update_term( $termId, MaviBelge_Core_Taxonomies::SECTOR_TAXONOMY, array( 'description' => wp_slash( $fields['description'] ) ) );
			if ( is_wp_error( $res ) ) {
				return false;
			}
		}
		foreach ( self::SECTOR_FIELD_META as $field => $metaKey ) {
			if ( array_key_exists( $field, $fields ) ) {
				update_term_meta( $termId, $metaKey, wp_slash( $fields[ $field ] ) );
			}
		}
		update_term_meta( $termId, self::HASH_META, $hash );
		clean_term_cache( $termId, MaviBelge_Core_Taxonomies::SECTOR_TAXONOMY );
		$term = get_term( $termId, MaviBelge_Core_Taxonomies::SECTOR_TAXONOMY );
		if ( ! ( $term instanceof WP_Term ) ) {
			return false;
		}
		if ( array_key_exists( 'description', $fields ) && $term->description !== $fields['description'] ) {
			return false;
		}
		foreach ( self::SECTOR_FIELD_META as $field => $metaKey ) {
			if ( array_key_exists( $field, $fields ) && ! MaviBelge_Core_Import_WordPress_Target_Writer::stored_equals( $fields[ $field ], get_term_meta( $termId, $metaKey, true ) ) ) {
				return false;
			}
		}
		return get_term_meta( $termId, self::HASH_META, true ) === $hash;
	}

	public function delete_created_sector_term( $termId, $sourceKey ) {
		if ( ! is_int( $termId ) || $termId <= 0 || ! is_string( $sourceKey ) ) {
			return false;
		}
		$term = get_term( $termId, MaviBelge_Core_Taxonomies::SECTOR_TAXONOMY );
		if ( ! ( $term instanceof WP_Term ) || get_term_meta( $termId, '_mb_import_source_key', true ) !== $sourceKey ) {
			return false;
		}
		$objects = get_objects_in_term( $termId, MaviBelge_Core_Taxonomies::SECTOR_TAXONOMY );
		if ( is_wp_error( $objects ) || array() !== $objects ) {
			return false;
		}
		$fees = get_posts(
			array(
				'post_type'        => 'mb_ucret',
				'post_status'      => 'any',
				'fields'           => 'ids',
				'posts_per_page'   => 1,
				'no_found_rows'    => true,
				'suppress_filters' => true,
				'meta_query'       => array( array( 'key' => self::SECTOR_META, 'value' => $term->slug ) ), // phpcs:ignore WordPress.DB.SlowDBQuery
			)
		);
		if ( ! is_array( $fees ) || array() !== $fees ) {
			return false;
		}
		if ( true !== wp_delete_term( $termId, MaviBelge_Core_Taxonomies::SECTOR_TAXONOMY ) ) {
			return false;
		}
		clean_term_cache( $termId, MaviBelge_Core_Taxonomies::SECTOR_TAXONOMY );
		return null === get_term( $termId, MaviBelge_Core_Taxonomies::SECTOR_TAXONOMY );
	}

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

	private function write_post_hash( $postId, $hash ) {
		if ( '' === $hash ) {
			delete_post_meta( $postId, self::HASH_META );
		} else {
			update_post_meta( $postId, self::HASH_META, $hash );
		}
	}
}
