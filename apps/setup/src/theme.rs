//! The window's own colour, shown before the page paints its first frame: the
//! page's ground in Windows' light or dark, so opening the window never flashes
//! the other one.

/// --ground in packages/ui/src/styles/tokens.css (and ui/index.html), as RGBA.
pub fn ground(dark: bool) -> (u8, u8, u8, u8) {
    if dark {
        (0x00, 0x00, 0x00, 0xFF)
    } else {
        (0xF5, 0xF5, 0xF7, 0xFF)
    }
}

#[cfg(test)]
mod tests {
    use super::ground;

    /// The page's --ground: the first one is light, the one in the dark block is dark.
    fn page_ground(dark: bool) -> (u8, u8, u8, u8) {
        let page = include_str!("../ui/index.html");
        let split = page.find("@media (prefers-color-scheme: dark)").expect("a dark block in index.html");
        let part = if dark { &page[split..] } else { &page[..split] };
        let at = part.find("--ground: #").expect("--ground in index.html") + "--ground: #".len();
        let hex = |i: usize| u8::from_str_radix(&part[at + i..at + i + 2], 16).unwrap();
        (hex(0), hex(2), hex(4), 0xFF)
    }

    #[test]
    fn matches_the_pages_ground_in_light_and_dark() {
        assert_eq!(ground(false), page_ground(false));
        assert_eq!(ground(true), page_ground(true));
    }

    #[test]
    fn the_page_paints_its_first_frame_in_the_systems_theme() {
        assert!(include_str!("../ui/index.html").contains(r#"<meta name="color-scheme" content="light dark">"#));
    }
}
