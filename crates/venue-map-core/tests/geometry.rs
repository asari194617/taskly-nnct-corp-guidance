use venue_map_core::*;

#[test]
fn exports_the_documented_abi_version() {
    assert_eq!(map_api_version(), 1);
}

#[test]
fn zoom_matches_the_map_range_and_integer_rounding() {
    for (input, expected) in [
        (-1.0, 50.0),
        (0.0, 50.0),
        (50.0, 50.0),
        (100.49, 100.0),
        (100.5, 101.0),
        (800.0, 800.0),
        (9999.0, 800.0),
        (f64::INFINITY, 800.0),
        (f64::NEG_INFINITY, 50.0),
        (f64::NAN, 100.0),
    ] {
        assert_eq!(map_clamp_zoom(input), expected);
    }
}

#[test]
fn fit_handles_portrait_landscape_and_missing_images() {
    assert_eq!(map_fit_width(1000.0, 500.0, 1000.0, 1000.0), 500.0);
    assert_eq!(map_fit_width(500.0, 1000.0, 1000.0, 1000.0), 500.0);
    assert_eq!(map_fit_width(1000.0, 500.0, 2000.0, 1000.0), 1000.0);
    assert_eq!(map_fit_width(0.0, 500.0, 2000.0, 1000.0), 0.0);
    assert_eq!(map_fit_width(-1.0, 500.0, 2000.0, 1000.0), 0.0);
    assert_eq!(map_fit_width(f64::NAN, 500.0, 2000.0, 1000.0), 0.0);
    for missing in [0.0, -1.0, f64::NAN, f64::INFINITY] {
        assert_eq!(map_fit_width(600.0, missing, 2000.0, 1000.0), 600.0);
        assert_eq!(map_fit_width(600.0, 500.0, missing, 1000.0), 600.0);
        assert_eq!(map_fit_width(600.0, 500.0, 2000.0, missing), 600.0);
    }
}

#[test]
fn zoom_preserves_the_drawing_point_under_both_anchors() {
    for extent in [320.0, 950.0, 1900.0] {
        for scroll in [0.0, 500.0, 2000.0] {
            for previous_point in [0.0, extent / 2.0, extent] {
                for point in [previous_point, previous_point + 20.0] {
                    for (old_zoom, new_zoom) in [(50.0, 800.0), (125.0, 100.0), (100.0, 100.0)] {
                        let next = map_zoom_scroll(
                            scroll,
                            extent,
                            previous_point,
                            point,
                            old_zoom,
                            new_zoom,
                        );
                        let before = (scroll + previous_point - extent / 2.0) / old_zoom;
                        let after = (next + point - extent / 2.0) / new_zoom;
                        assert!((before - after).abs() < 1e-10);
                    }
                }
            }
        }
    }
}

#[test]
fn invalid_camera_inputs_never_propagate_nan_or_infinity() {
    let valid = [500.0, 1000.0, 250.0, 300.0, 100.0, 125.0];
    for index in 0..valid.len() {
        for invalid in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
            let mut input = valid;
            input[index] = invalid;
            let result =
                map_zoom_scroll(input[0], input[1], input[2], input[3], input[4], input[5]);
            assert_eq!(result, if index == 0 { 0.0 } else { 500.0 });
        }
    }
    for index in [1, 4, 5] {
        let mut input = valid;
        input[index] = -1.0;
        assert_eq!(
            map_zoom_scroll(input[0], input[1], input[2], input[3], input[4], input[5]),
            500.0
        );
    }
    assert_eq!(
        map_zoom_scroll(500.0, 1000.0, 250.0, 300.0, 0.0, 125.0),
        500.0
    );
    assert_eq!(
        map_zoom_scroll(500.0, 1000.0, 250.0, 300.0, 100.0, 0.0),
        500.0
    );
    assert_eq!(
        map_zoom_scroll(f64::MAX, 1.0, f64::MAX, 1.0, 1.0, 800.0),
        f64::MAX
    );
}

#[test]
fn booth_bounds_accept_import_tolerance_but_reject_invalid_hit_targets() {
    assert_eq!(map_valid_booth(0.0, 0.0, 1.001, 1.001), 1);
    assert_eq!(map_valid_booth(0.5, 0.5, 0.5, 0.5), 1);
    let valid = [0.1, 0.2, 0.3, 0.4];
    for index in 0..valid.len() {
        for invalid in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY, -0.1] {
            let mut input = valid;
            input[index] = invalid;
            assert_eq!(map_valid_booth(input[0], input[1], input[2], input[3]), 0);
        }
    }
    assert_eq!(map_valid_booth(0.9, 0.0, 0.2, 0.2), 0);
    assert_eq!(map_valid_booth(0.0, 0.9, 0.2, 0.2), 0);
    assert_eq!(map_valid_booth(0.0, 0.0, 0.0, 0.1), 0);
    assert_eq!(map_valid_booth(0.0, 0.0, 0.1, 0.0), 0);
}

#[test]
fn hover_label_flips_and_clamps_near_all_viewport_edges() {
    assert_eq!(map_tooltip_axis(100.0, 1000.0, 200.0), 112.0);
    assert_eq!(map_tooltip_axis(950.0, 1000.0, 200.0), 738.0);
    assert_eq!(map_tooltip_axis(-30.0, 1000.0, 200.0), 8.0);
    assert_eq!(map_tooltip_axis(1200.0, 1000.0, 200.0), 792.0);
    assert_eq!(map_tooltip_axis(100.0, 100.0, 200.0), 8.0);
    let valid = [100.0, 1000.0, 200.0];
    for index in 0..valid.len() {
        for invalid in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
            let mut input = valid;
            input[index] = invalid;
            assert_eq!(map_tooltip_axis(input[0], input[1], input[2]), 8.0);
        }
    }
    assert_eq!(map_tooltip_axis(100.0, -1.0, 200.0), 8.0);
    assert_eq!(map_tooltip_axis(100.0, 1000.0, -1.0), 8.0);
}
