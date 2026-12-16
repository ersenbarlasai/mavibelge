<?php
/**
 * 2026-12-16 — MaviBelge_Core_Import_Tariff_Occupation_Store'un WordPress uygulaması.
 *
 * Yazdıkları: YENİ taslak `mb_yeterlilik` + ücretin `_mb_qualification_id` alanı. Ücretin adı, fiyatı, durumu ve diğer alanları
 * ile var olan meslek kayıtları DEĞİŞMEZ. Silme yalnız geri almadadır (çağıran, kaydın değişmediğini parmak iziyle doğrular).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class MaviBelge_Core_Import_WP_Tariff_Occupation_Store implements MaviBelge_Core_Import_Tariff_Occupation_Store {

	const STATE_OPTION = 'mavibelge_core_tariff_occupations_state';
	const LINK_META    = '_mb_qualification_id';

	public function find_unlinked_fees() {
		$ids = get_posts(
			array(
				'post_type'        => 'mb_ucret',
				'post_status'      => 'publish',
				'fields'           => 'ids',
				'posts_per_page'   => -1,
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
			$id = (int) $id;
			if ( 'active' !== get_post_meta( $id, '_mb_record_status', true ) || 0 !== (int) get_post_meta( $id, self::LINK_META, true ) ) {
				continue;
			}
			$out[] = array(
				'id'          => $id,
				'name'        => trim( (string) get_post_meta( $id, '_mb_profession_name', true ) ),
				'level'       => (string) get_post_meta( $id, '_mb_level', true ),
				'sector_slug' => (string) get_post_meta( $id, '_mb_sector_slug', true ),
			);
		}
		return $out;
	}

	public function sector_term_id( $slug ) {
		if ( ! taxonomy_exists( 'mb_sektor' ) ) {
			return null;
		}
		$term = get_term_by( 'slug', $slug, 'mb_sektor' );
		return $term instanceof WP_Term && $term->slug === $slug ? (int) $term->term_id : 0;
	}

	public function find_qualifications( $title, $level ) {
		global $wpdb;
		$ids = $wpdb->get_col( $wpdb->prepare( "SELECT ID FROM {$wpdb->posts} WHERE post_type = 'mb_yeterlilik' AND post_status NOT IN ('trash','auto-draft','inherit') AND post_title = %s ORDER BY ID ASC LIMIT 20", $title ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
		if ( ! is_array( $ids ) || '' !== $wpdb->last_error ) {
			return null;
		}
		$out = array();
		foreach ( $ids as $id ) {
			if ( (string) get_post_meta( (int) $id, '_mb_level', true ) === $level ) {
				$out[] = (int) $id;
			}
		}
		return $out;
	}

	public function create_draft_qualification( $title, $level, $sectorTermId ) {
		$id = wp_insert_post(
			wp_slash(
				array(
					'post_type'    => 'mb_yeterlilik',
					'post_status'  => 'draft',
					'post_title'   => $title,
					'post_content' => '',
				)
			),
			true
		);
		if ( is_wp_error( $id ) || ! is_int( $id ) || $id <= 0 ) {
			return 'qualification_insert_failed';
		}
		update_post_meta( $id, '_mb_level', $level );
		update_post_meta( $id, '_mb_record_status', 'active' );
		$set = wp_set_object_terms( $id, array( $sectorTermId ), 'mb_sektor', false );
		if ( is_wp_error( $set ) ) {
			return 'sector_write_failed';
		}
		clean_post_cache( $id );
		$post  = get_post( $id );
		$terms = wp_get_object_terms( $id, 'mb_sektor', array( 'fields' => 'ids' ) );
		if ( ! ( $post instanceof WP_Post ) || 'draft' !== $post->post_status || $post->post_title !== $title || (string) get_post_meta( $id, '_mb_level', true ) !== $level
			|| 'active' !== get_post_meta( $id, '_mb_record_status', true ) || '' !== (string) get_post_meta( $id, '_mb_myk_code', true )
			|| is_wp_error( $terms ) || array( $sectorTermId ) !== array_map( 'intval', $terms ) ) {
			return 'readback_mismatch';
		}
		return $id;
	}

	public function fee_link( $feeId ) {
		$post = is_int( $feeId ) && $feeId > 0 ? get_post( $feeId ) : null;
		return $post instanceof WP_Post && 'mb_ucret' === $post->post_type && 'trash' !== $post->post_status ? (int) get_post_meta( $feeId, self::LINK_META, true ) : null;
	}

	public function set_fee_link( $feeId, $expected, $qualificationId ) {
		if ( $this->fee_link( $feeId ) !== $expected ) {
			return false;
		}
		update_post_meta( $feeId, self::LINK_META, $qualificationId );
		clean_post_cache( $feeId );
		return $this->fee_link( $feeId ) === $qualificationId;
	}

	public function qualification_fingerprint( $postId ) {
		$post = is_int( $postId ) && $postId > 0 ? get_post( $postId ) : null;
		if ( ! ( $post instanceof WP_Post ) || 'mb_yeterlilik' !== $post->post_type ) {
			return null;
		}
		$meta = array();
		foreach ( get_post_meta( $postId ) as $key => $values ) {
			if ( 0 === strpos( (string) $key, '_mb_' ) ) {
				$meta[ (string) $key ] = array_map( 'strval', (array) $values );
			}
		}
		ksort( $meta, SORT_STRING );
		$terms = wp_get_object_terms( $postId, 'mb_sektor', array( 'fields' => 'ids' ) );
		if ( is_wp_error( $terms ) ) {
			return null;
		}
		$terms = array_map( 'intval', $terms );
		sort( $terms );
		return hash( 'sha256', wp_json_encode( array( $post->post_title, $post->post_status, $post->post_content, $post->post_excerpt, $post->post_name, $post->post_password, $meta, $terms, (int) get_post_thumbnail_id( $postId ) ) ) );
	}

	public function delete_qualification( $postId ) {
		$post = is_int( $postId ) && $postId > 0 ? get_post( $postId ) : null;
		if ( ! ( $post instanceof WP_Post ) || 'mb_yeterlilik' !== $post->post_type || 'draft' !== $post->post_status ) {
			return false;
		}
		$deleted = wp_delete_post( $postId, true );
		clean_post_cache( $postId );
		return false !== $deleted && null !== $deleted && ! ( get_post( $postId ) instanceof WP_Post );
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
		update_option( self::STATE_OPTION, $state, false );
		return get_option( self::STATE_OPTION, null ) === $state;
	}
}
