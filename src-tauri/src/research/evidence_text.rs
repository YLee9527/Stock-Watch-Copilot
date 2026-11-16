//! Bounded, non-executing document text extraction, not rendered visibility or semantic proof.
use html5ever::tokenizer::{
    states::RawKind, BufferQueue, EndTag, StartTag, Token, TokenSink, TokenSinkResult, Tokenizer,
};
use std::cell::RefCell;

fn media_type(content_type: &str) -> String {
    content_type
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase()
}

pub fn supported_type(content_type: &str) -> bool {
    matches!(
        media_type(content_type).as_str(),
        "text/html" | "text/plain"
    )
}

#[derive(Default)]
struct TextSink {
    text: RefCell<String>,
    suppressed: RefCell<Vec<String>>,
}

fn boundary(tag: &str) -> bool {
    matches!(
        tag,
        "address"
            | "article"
            | "aside"
            | "blockquote"
            | "br"
            | "div"
            | "dl"
            | "dt"
            | "dd"
            | "fieldset"
            | "figcaption"
            | "figure"
            | "footer"
            | "form"
            | "h1"
            | "h2"
            | "h3"
            | "h4"
            | "h5"
            | "h6"
            | "header"
            | "hr"
            | "li"
            | "main"
            | "nav"
            | "ol"
            | "p"
            | "pre"
            | "section"
            | "table"
            | "td"
            | "th"
            | "tr"
            | "ul"
    )
}

impl TokenSink for TextSink {
    type Handle = ();

    fn process_token(&self, token: Token, _: u64) -> TokenSinkResult<()> {
        match token {
            Token::TagToken(tag) => {
                let name = tag.name.to_string();
                if boundary(&name) {
                    // Never assemble a quoted sentence out of unrelated paragraphs/table cells.
                    self.text.borrow_mut().push('\0');
                }
                if tag.kind == EndTag {
                    let mut suppressed = self.suppressed.borrow_mut();
                    if suppressed.last() == Some(&name) {
                        suppressed.pop();
                        self.text.borrow_mut().push('\0');
                    }
                } else if tag.kind == StartTag {
                    let excluded = matches!(
                        name.as_str(),
                        "head"
                            | "script"
                            | "style"
                            | "template"
                            | "noscript"
                            | "iframe"
                            | "object"
                            | "svg"
                            | "math"
                            | "title"
                    );
                    let hidden = tag.attrs.iter().any(|attr| {
                        let key = attr.name.local.as_ref();
                        matches!(key, "hidden" | "inert")
                            || (key == "aria-hidden" && attr.value.eq_ignore_ascii_case("true"))
                            // Conservatively omit inline-styled subtrees; no CSS execution.
                            || key == "style"
                    });
                    // Suppress until the matching tag closes. Malformed nesting can only
                    // remove text, never expose the contents of an excluded subtree.
                    if excluded || hidden {
                        self.text.borrow_mut().push('\0');
                        if !matches!(
                            name.as_str(),
                            "area"
                                | "base"
                                | "br"
                                | "col"
                                | "embed"
                                | "hr"
                                | "img"
                                | "input"
                                | "link"
                                | "meta"
                                | "param"
                                | "source"
                                | "track"
                                | "wbr"
                        ) {
                            self.suppressed.borrow_mut().push(name.clone());
                        }
                    } else if self.suppressed.borrow().last() == Some(&name) {
                        // Preserve nested same-name hidden containers.
                        self.suppressed.borrow_mut().push(name.clone());
                    }
                    match name.as_str() {
                        "script" => return TokenSinkResult::RawData(RawKind::ScriptData),
                        "style" | "iframe" | "noscript" => {
                            return TokenSinkResult::RawData(RawKind::Rawtext);
                        }
                        "title" | "textarea" => return TokenSinkResult::RawData(RawKind::Rcdata),
                        _ => {}
                    }
                }
            }
            Token::CharacterTokens(text) if self.suppressed.borrow().is_empty() => {
                self.text.borrow_mut().push_str(&text);
            }
            Token::CommentToken(_) | Token::NullCharacterToken => {
                self.text.borrow_mut().push('\0');
            }
            _ => {}
        }
        TokenSinkResult::Continue
    }
}

pub fn extract(content_type: &str, bytes: &[u8]) -> Option<String> {
    if !supported_type(content_type)
        || bytes.len() > 2_000_000
        || bytes.contains(&0)
        || bytes.starts_with(b"%PDF-")
        || bytes.starts_with(b"PK\x03\x04")
    {
        return None;
    }
    let text = crate::decode_market_text(bytes);
    let prefix = text.trim_start_matches(|ch: char| ch.is_whitespace() || ch == '\u{feff}');
    if prefix.starts_with("%PDF-")
        || prefix.starts_with("PK\u{3}\u{4}")
        || text
            .chars()
            .any(|ch| ch.is_control() && !ch.is_whitespace())
    {
        return None;
    }
    if media_type(content_type) == "text/plain" {
        // A mislabeled HTML response must not expose script/attribute text as plain text.
        if text.contains('<') || text.contains('>') {
            return None;
        }
        return Some(text);
    }
    let input = BufferQueue::default();
    input.push_back(text.into());
    let tokenizer = Tokenizer::new(TextSink::default(), Default::default());
    let _ = tokenizer.feed(&input);
    tokenizer.end();
    Some(tokenizer.sink.text.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn matches(html: &str, excerpt: &str) -> bool {
        let text = extract("text/html; charset=utf-8", html.as_bytes()).unwrap();
        let normalize = |text: &str| text.split_whitespace().collect::<String>();
        normalize(&text).contains(&normalize(excerpt))
    }

    #[test]
    fn matches_inline_body_text_and_decodes_entities_without_matching_attributes_or_comments() {
        assert!(matches(
            "<p>贵州茅台<b>2025年</b>营收&nbsp;增长&amp;现金流改善</p>",
            "贵州茅台2025年营收 增长&现金流改善"
        ));
        for html in [
            "<!--贵州茅台2025年营收增长-->",
            "<a title='贵州茅台2025年营收增长'>链接</a>",
            "<head><title>贵州茅台2025年营收增长</title></head><p>正文</p>",
        ] {
            assert!(!matches(html, "贵州茅台2025年营收增长"));
        }
    }

    #[test]
    fn excludes_script_style_hidden_templates_and_nested_hidden_containers() {
        let excerpt = "贵州茅台2025年营收增长";
        for tag in [
            "script", "style", "template", "noscript", "iframe", "svg", "object",
        ] {
            assert!(!matches(
                &format!("<{tag}>{excerpt}</{tag}><p>正文</p>"),
                excerpt
            ));
        }
        for attr in [
            "hidden",
            "inert",
            "aria-hidden='TRUE'",
            "style='display:none'",
        ] {
            assert!(!matches(
                &format!("<div {attr}><div>隐藏</div>{excerpt}</div>"),
                excerpt
            ));
        }
        assert!(!matches(
            "<script>let x = '<p>贵州茅台2025年营收增长</p>';</script>",
            excerpt
        ));
        assert!(matches(
            "<script>let x = '<div>';</script><p>贵州茅台2025年营收增长</p>",
            excerpt
        ));
        assert!(!matches(
            "<div hidden><span hidden>隐藏</div>贵州茅台2025年营收增长",
            excerpt
        ));
    }

    #[test]
    fn never_joins_unrelated_blocks_cells_or_hidden_gaps() {
        for html in [
            "<p>贵州茅台</p><p>2025年营收增长</p>",
            "<tr><td>贵州茅台</td><td>2025年营收增长</td></tr>",
            "贵州茅台<span hidden>其他公司</span>2025年营收增长",
            "贵州茅台<!--其他公司-->2025年营收增长",
        ] {
            assert!(!matches(html, "贵州茅台2025年营收增长"));
        }
    }

    #[test]
    fn refuses_binary_unsupported_and_mislabeled_responses() {
        for (kind, bytes) in [
            ("application/pdf", b"%PDF-1.7 text".as_slice()),
            ("text/html", b"%PDF-1.7 text"),
            ("text/plain", b"%PDF-1.7 text"),
            ("text/plain", b"<script>text</script>"),
            ("", b"plain"),
            ("text/html", "\u{feff}  %PDF-1.7 text".as_bytes()),
            ("application/json", b"{\"excerpt\":\"text\"}"),
            ("text/html", b"binary\0text"),
        ] {
            assert!(extract(kind, bytes).is_none());
        }
        assert_eq!(
            extract("Text/Plain; charset=utf-8", b"original text"),
            Some("original text".into())
        );
        assert!(extract("text/plain", &vec![b'x'; 2_000_001]).is_none());
    }
}
