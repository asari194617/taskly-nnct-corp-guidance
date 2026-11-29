//! Small, allocation-free camera geometry shared by all map input methods.
//!
//! Scalar exports avoid object serialization and linear-memory ownership at the
//! JavaScript boundary. Geometry uses CSS pixels, except normalized booth bounds.

/// Reject mismatched cached kernels before calling their scalar ABI.
#[no_mangle]
pub extern "C" fn map_api_version() -> i32 {
    1
}

/// Preserve the map's integer percentage range. Invalid input resets to fit.
#[no_mangle]
pub extern "C" fn map_clamp_zoom(value: f64) -> f64 {
    if value.is_nan() {
        return 100.0;
    }
    value.clamp(50.0, 800.0).round()
}

/// Fit the drawing inside the viewport while keeping its original aspect ratio.
/// Unknown image dimensions retain the available viewport width until loading.
#[no_mangle]
pub extern "C" fn map_fit_width(
    viewport_width: f64,
    viewport_height: f64,
    image_width: f64,
    image_height: f64,
) -> f64 {
    if !viewport_width.is_finite() || viewport_width <= 0.0 {
        return 0.0;
    }
    if !viewport_height.is_finite()
        || viewport_height <= 0.0
        || !image_width.is_finite()
        || image_width <= 0.0
        || !image_height.is_finite()
        || image_height <= 0.0
    {
        return viewport_width;
    }
    viewport_width.min(viewport_height * image_width / image_height)
}

/// Scroll offset that keeps the same drawing point under a zoom/pinch anchor.
/// The half-viewport term accounts for the map's surrounding drag padding.
/// A negative result is intentional: the browser clamps it to its scroll range.
#[no_mangle]
pub extern "C" fn map_zoom_scroll(
    scroll: f64,
    viewport_extent: f64,
    previous_point: f64,
    point: f64,
    old_zoom: f64,
    new_zoom: f64,
) -> f64 {
    let fallback = if scroll.is_finite() { scroll } else { 0.0 };
    if !scroll.is_finite()
        || !viewport_extent.is_finite()
        || viewport_extent < 0.0
        || !previous_point.is_finite()
        || !point.is_finite()
        || !old_zoom.is_finite()
        || old_zoom <= 0.0
        || !new_zoom.is_finite()
        || new_zoom <= 0.0
    {
        return fallback;
    }
    let half = viewport_extent / 2.0;
    let next = (scroll + previous_point - half) * (new_zoom / old_zoom) + half - point;
    if next.is_finite() {
        next
    } else {
        fallback
    }
}

/// Validate source coordinates before creating a booth hit target.
/// A 0.001 tolerance matches the existing imported drawing coordinate format.
#[no_mangle]
pub extern "C" fn map_valid_booth(x: f64, y: f64, width: f64, height: f64) -> i32 {
    i32::from(
        [x, y, width, height].iter().all(|value| value.is_finite())
            && x >= 0.0
            && y >= 0.0
            && width > 0.0
            && height > 0.0
            && x + width <= 1.001
            && y + height <= 1.001,
    )
}

/// Position a hover label near the pointer; flip before it crosses the edge.
#[no_mangle]
pub extern "C" fn map_tooltip_axis(point: f64, extent: f64, tooltip_extent: f64) -> f64 {
    const GAP: f64 = 12.0;
    const EDGE: f64 = 8.0;
    if !point.is_finite()
        || !extent.is_finite()
        || extent < 0.0
        || !tooltip_extent.is_finite()
        || tooltip_extent < 0.0
    {
        return EDGE;
    }
    let mut position = point + GAP;
    if position + tooltip_extent > extent - EDGE {
        position = point - tooltip_extent - GAP;
    }
    position.min(extent - tooltip_extent - EDGE).max(EDGE)
}
