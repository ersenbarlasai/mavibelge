<?php
/**
 * 2026-12-10 — meslek belgesi kartı (yeterlilik detayı, "Meslek Talimatları ve Belgeler"). Girdi
 * MaviBelge_Core_Content_Service::build_occupation_document_dto(): servis yalnız yayında + aktif + süresi dolmamış +
 * diskte okunabilir PDF'i olan kayıtları döndürür. PDF HTML'e dönüştürülmez; tarayıcıda açılır veya indirilir.
 *
 * $args:
 * - item (array, zorunlu)
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

$item = isset( $args['item'] ) && is_array( $args['item'] ) ? $args['item'] : array();
if ( empty( $item['id'] ) || empty( $item['file']['url'] ) ) {
	return;
}
$file = $item['file'];
$meta = array( $item['type_label'] );
if ( '' !== $item['document_number'] ) {
	/* translators: %s: document number */
	$meta[] = sprintf( __( 'No: %s', 'mavibelge' ), $item['document_number'] );
}
if ( '' !== $item['version'] ) {
	/* translators: %s: document revision */
	$meta[] = sprintf( __( 'Revizyon: %s', 'mavibelge' ), $item['version'] );
}
$meta[] = trim( $file['type_label'] . ' ' . $file['size'] );
?>
<div class="doc-card occupation-doc">
	<div class="doc-icon" aria-hidden="true"><?php echo mavibelge_icon_svg( 'ui', 'document', 'icon-24' ); // phpcs:ignore WordPress.Security.EscapeOutput -- sabit, kayıtlı SVG ?></div>
	<div class="occupation-doc-body">
		<h3 class="occupation-doc-title"><?php echo esc_html( $item['title'] ); ?></h3>
		<div class="doc-meta"><?php echo esc_html( implode( ' · ', $meta ) ); ?></div>
		<?php if ( '' !== $item['scope_note'] || ! empty( $item['fee_names'] ) ) : ?>
			<p class="doc-meta occupation-doc-scope">
				<?php
				if ( '' !== $item['scope_note'] ) {
					/* translators: %s: scope note */
					echo esc_html( sprintf( __( 'Kapsam: yalnız %s', 'mavibelge' ), $item['scope_note'] ) );
				}
				if ( ! empty( $item['fee_names'] ) ) {
					echo '' !== $item['scope_note'] ? ' · ' : '';
					/* translators: %s: tariff names */
					echo esc_html( sprintf( __( 'Geçerli tarife: %s', 'mavibelge' ), implode( ', ', $item['fee_names'] ) ) );
				}
				?>
			</p>
		<?php endif; ?>
		<div class="occupation-doc-actions">
			<a class="btn btn-primary btn-sm" href="<?php echo esc_url( $file['url'] ); ?>" target="_blank" rel="noopener">
				<?php esc_html_e( 'PDF Görüntüle', 'mavibelge' ); ?><span class="screen-reader-text">: <?php echo esc_html( $item['title'] ); ?> <?php esc_html_e( '(yeni sekmede açılır)', 'mavibelge' ); ?></span>
			</a>
			<a class="btn btn-secondary btn-sm" href="<?php echo esc_url( $file['url'] ); ?>" download>
				<?php esc_html_e( 'İndir', 'mavibelge' ); ?><span class="screen-reader-text">: <?php echo esc_html( $item['title'] . ' (' . $file['type_label'] . ' ' . $file['size'] . ')' ); ?></span>
			</a>
		</div>
	</div>
</div>
