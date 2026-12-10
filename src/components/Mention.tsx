// "@homi" is a mention. Once the word is finished it becomes a chip in the field;
// the value sent to the helper stays the plain text "@homi", which is what the
// comment parser matches.
import { forwardRef, useEffect, useRef } from 'react';
import type { KeyboardEvent, ClipboardEvent } from 'react';
import { cn } from '@/lib/utils';

const MENTION = /@homi\b/gi;

export function MentionText({ text }: { text: string }) {
  const bits = text.split(/(@homi\b)/gi);
  return <>{bits.map((b, i) => (/^@homi$/i.test(b) ? <span key={i} className="mention">@homi</span> : b))}</>;
}

function serialize(el: HTMLElement) {
  let s = '';
  const walk = (n: Node) => {
    n.childNodes.forEach((c) => {
      if (c.nodeType === Node.TEXT_NODE) s += c.textContent ?? '';
      else if ((c as HTMLElement).dataset?.mention) s += '@homi';
      else walk(c);
    });
  };
  walk(el);
  return s.replace(/\u00a0/g, ' ').replace(/\n/g, '');
}

function caretOffset(el: HTMLElement) {
  const sel = getSelection();
  if (!sel?.rangeCount || !el.contains(sel.getRangeAt(0).endContainer)) return serialize(el).length;
  const { endContainer, endOffset } = sel.getRangeAt(0);
  let n = 0;
  const walk = (p: Node): boolean => {
    for (const c of p.childNodes) {
      if (c === endContainer) { n += endOffset; return true; }
      if (c.nodeType === Node.TEXT_NODE) n += c.textContent?.length ?? 0;
      else if ((c as HTMLElement).dataset?.mention) {
        if (c.contains(endContainer)) { n += '@homi'.length; return true; }
        n += '@homi'.length;
      } else if (walk(c)) return true;
    }
    return false;
  };
  return walk(el) ? n : serialize(el).length;
}

function hasRawMention(el: HTMLElement) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let n: Node | null;
  while ((n = walker.nextNode())) {
    if ((n.parentElement as HTMLElement | null)?.dataset?.mention) continue;
    if (MENTION.test(n.textContent ?? '')) { MENTION.lastIndex = 0; return true; }
    MENTION.lastIndex = 0;
  }
  return false;
}

// The chip sitting right where Backspace would land. Empty text nodes from painting don't count.
function chipBeforeCaret() {
  const sel = getSelection();
  if (!sel?.rangeCount || !sel.isCollapsed) return null;
  const { startContainer, startOffset } = sel.getRangeAt(0);
  const skip = (n: Node | null) => {
    let x = n;
    while (x && x.nodeType === Node.TEXT_NODE && !(x.textContent ?? '').length) x = x.previousSibling;
    return x;
  };
  const before = startContainer.nodeType === Node.TEXT_NODE
    ? (startOffset === 0 ? skip(startContainer.previousSibling) : null)
    : skip(startContainer.childNodes[startOffset - 1] ?? null);
  return before && (before as HTMLElement).dataset?.mention ? before as HTMLElement : null;
}

function chip() {
  const span = document.createElement('span');
  span.dataset.mention = 'homi';
  span.contentEditable = 'false';
  span.className = 'mention';
  span.textContent = '@homi';
  return span;
}

// Rebuild the field so every finished "@homi" is a chip, and put the caret back.
function paint(el: HTMLElement, text: string, caret: number) {
  const frag = document.createDocumentFragment();
  let last = 0, caretNode: Text | null = null, caretOff = 0;
  const take = (chunk: string, from: number) => {
    const node = document.createTextNode(chunk);
    frag.append(node);
    if (caret >= from && caret <= from + chunk.length) { caretNode = node; caretOff = caret - from; }
  };
  MENTION.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = MENTION.exec(text))) {
    take(text.slice(last, m.index), last);
    frag.append(chip());
    const end = m.index + m[0].length;
    // Caret landed inside the word we just chipped: sit just after the chip.
    if (caret > m.index && caret < end) {
      const node = document.createTextNode('');
      frag.append(node);
      caretNode = node;
      caretOff = 0;
    }
    last = end;
  }
  take(text.slice(last), last);
  el.replaceChildren(frag);
  if (document.activeElement !== el) return;
  if (!caretNode) return;
  const range = document.createRange();
  range.setStart(caretNode, Math.min(caretOff, caretNode.length));
  range.collapse(true);
  const sel = getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

type Props = {
  value: string;
  onChange: (value: string) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void;
  onFocus?: () => void;
  placeholder?: string;
  label: string;
  className?: string;
  autoFocus?: boolean;
};

export const MentionInput = forwardRef<HTMLDivElement, Props>(function MentionInput({ value, onChange, onKeyDown, onFocus, placeholder, label, className, autoFocus }, ref) {
  const local = useRef<HTMLDivElement>(null);
  const setRef = (el: HTMLDivElement | null) => {
    local.current = el;
    if (typeof ref === 'function') ref(el);
    else if (ref) ref.current = el;
  };

  // React only auto-focuses form elements, not a contenteditable div.
  useEffect(() => { if (autoFocus) local.current?.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = local.current;
    if (!el || serialize(el) === value) return;
    paint(el, value, document.activeElement === el ? value.length : 0);
  }, [value]);

  const sync = () => {
    const el = local.current;
    if (!el) return;
    if (hasRawMention(el)) paint(el, serialize(el), caretOffset(el));
    else if (!serialize(el)) el.replaceChildren();
    const next = serialize(el);
    if (next !== value) onChange(next);
  };

  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain').replace(/\s+/g, ' ');
    const sel = getSelection();
    if (!sel?.rangeCount) return;
    const range = sel.getRangeAt(0);
    range.deleteContents();
    const node = document.createTextNode(text);
    range.insertNode(node);
    range.setStart(node, node.length);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    sync();
  };

  return (
    <div
      ref={setRef}
      role="textbox"
      aria-multiline="false"
      aria-label={label}
      data-placeholder={placeholder}
      data-empty={value ? undefined : ''}
      contentEditable
      suppressContentEditableWarning
      spellCheck
      onInput={sync}
      onPaste={onPaste}
      onFocus={onFocus}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        if (e.defaultPrevented || e.nativeEvent.isComposing) return;
        // Backspace on a chip unwraps it to plain "@hom". Typing the i again makes the chip.
        if (e.key === 'Backspace' && !e.metaKey && !e.ctrlKey && !e.altKey) {
          const mention = chipBeforeCaret();
          if (mention) {
            e.preventDefault();
            const text = document.createTextNode('@hom');
            mention.replaceWith(text);
            const range = document.createRange();
            range.setStart(text, text.length);
            range.collapse(true);
            const sel = getSelection();
            sel?.removeAllRanges();
            sel?.addRange(range);
            sync();
            return;
          }
        }
        if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.closest('form')?.requestSubmit(); }
      }}
      className={cn('mention-input', className)}
    />
  );
});
