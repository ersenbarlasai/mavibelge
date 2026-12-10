<?php
/**
 * Homepage "Başvurudan Belgelendirmeye" 4-step band. Static explanatory
 * copy (process description, not yeterlilik/ücret/haber/referans data),
 * verbatim from tanitim-site/index.html.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

// 2026-12-09: sektör sayısı sabit "14" değil, gerçek mb_sektor terim sayısı (yoksa sayı içermeyen metin).
$mb_sector_count = function_exists( 'mavibelge_get_sector_count' ) ? mavibelge_get_sector_count() : 0;
$steps           = array(
	array(
		'title' => __( 'Mesleğini Seç', 'mavibelge' ),
		/* translators: %s: gerçek meslek grubu (mb_sektor terimi) sayısı. */
		'text'  => $mb_sector_count > 0 ? sprintf( __( '%s sektör içinden kendi mesleğini ve yeterlilik seviyeni bul.', 'mavibelge' ), number_format_i18n( $mb_sector_count ) ) : __( 'Sektörler içinden kendi mesleğini ve yeterlilik seviyeni bul.', 'mavibelge' ),
	),
	array(
		'title' => __( 'Başvurunu Tamamla', 'mavibelge' ),
		'text'  => __( 'Online başvuru formunu doldur, gerekli belgeleri yükle.', 'mavibelge' ),
	),
	array(
		'title' => __( 'Sınava Katıl', 'mavibelge' ),
		'text'  => __( 'Teorik ve performans sınavına belirlenen tarihte katıl.', 'mavibelge' ),
	),
	array(
		'title' => __( 'Belgeni Al', 'mavibelge' ),
		'text'  => __( 'Başarılı olduğunda MYK Mesleki Yeterlilik Belgeni al.', 'mavibelge' ),
	),
);
?>
<section>
	<div class="container">
		<?php
		get_template_part(
			'template-parts/components/section-heading',
			null,
			array(
				'title'       => __( 'Başvurudan Belgelendirmeye', 'mavibelge' ),
				'description' => __( 'Dört adımda mesleki yeterlilik belgenize ulaşın.', 'mavibelge' ),
			)
		);
		?>
		<div class="process-steps">
			<?php foreach ( $steps as $index => $step ) : ?>
				<div class="process-step">
					<div class="step-num"><?php echo esc_html( (string) ( $index + 1 ) ); ?></div>
					<h3><?php echo esc_html( $step['title'] ); ?></h3>
					<p><?php echo esc_html( $step['text'] ); ?></p>
				</div>
			<?php endforeach; ?>
		</div>
	</div>
</section>
