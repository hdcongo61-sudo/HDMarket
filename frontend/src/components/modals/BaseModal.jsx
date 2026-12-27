import React, { useCallback, useId, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { XMarkIcon } from '@heroicons/react/24/outline';
import useSheetDismiss from './useSheetDismiss';
import './sheet-motion.css';

const SIZE_CLASS_MAP = {
  sm: 'sm:max-w-md',
  md: 'sm:max-w-lg',
  lg: 'sm:max-w-2xl',
  xl: 'sm:max-w-4xl',
  full: 'sm:max-w-6xl'
};

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(',');

const cx = (...parts) => parts.filter(Boolean).join(' ');
// Each mounted dialog owns its focus target, but only the top dialog handles keys.
const dialogs = [];
let restorePageStyles;

// Native Back must consume an open modal rather than navigate away from the
// page beneath it. Only explicitly safe, noncritical dialogs are dismissed.
export function consumeModalNativeBack() {
  const dialog = dialogs.at(-1);
  if (!dialog) return false;
  dialog.dismissForNativeBack();
  return true;
}
const MODAL_LOCK_COUNT_ATTR = 'data-hdmarket-modal-lock-count';
const MODAL_LOCK_SCROLL_Y_ATTR = 'data-hdmarket-modal-scroll-y';

const getFocusableElements = (node) => {
  if (!node) return [];
  return Array.from(node.querySelectorAll(FOCUSABLE_SELECTOR)).filter((el) => {
    if (!(el instanceof HTMLElement)) return false;
    const style = window.getComputedStyle(el);
    return el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[hidden], [inert]') &&
      el.getClientRects().length > 0 && style.visibility !== 'hidden';
  });
};

export default function BaseModal({
  isOpen,
  onClose,
  children,
  size = 'md',
  mobileSheet = true,
  fullscreen = false,
  swipeToDismiss = false,
  nativeBackDismiss = swipeToDismiss,
  closeOnEsc = true,
  closeOnBackdrop = true,
  lockScroll = true,
  ariaLabel,
  ariaLabelledBy,
  panelClassName = '',
  rootClassName = '',
  backdropClassName = '',
  initialFocusSelector = '[data-autofocus]',
  role = 'dialog'
}) {
  const panelRef = useRef(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  const closeOnEscRef = useRef(closeOnEsc);
  const nativeBackDismissRef = useRef(false);
  nativeBackDismissRef.current = nativeBackDismiss && closeOnEsc && closeOnBackdrop && role === 'dialog';
  const [keyboardInset, setKeyboardInset] = useState(0);
  // Gesture closure is opt-in because a generic dialog can contain unsaved
  // forms, payment actions or other critical work.
  const sheetGestureEnabled = isOpen && mobileSheet && !fullscreen && role === 'dialog' &&
    swipeToDismiss && closeOnEsc && closeOnBackdrop && typeof onClose === 'function';
  const isTopPanel = useCallback(() => dialogs.at(-1)?.panel === panelRef.current, []);
  useSheetDismiss({ enabled: sheetGestureEnabled, panelRef, onCloseRef, isTop: isTopPanel });

  const sizeClass = SIZE_CLASS_MAP[size] || SIZE_CLASS_MAP.md;
  const rootLayoutClass = fullscreen
    ? 'items-stretch justify-center'
    : mobileSheet
    ? 'items-end justify-center sm:items-center'
    : 'items-center justify-center';

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    closeOnEscRef.current = closeOnEsc;
  }, [closeOnEsc]);

  useEffect(() => {
    if (!isOpen || fullscreen || typeof window === 'undefined') return undefined;
    const viewport = window.visualViewport;
    if (!viewport) return undefined;

    const updateInset = () => {
      const overlap = Math.max(
        0,
        window.innerHeight - viewport.height - viewport.offsetTop
      );
      setKeyboardInset(overlap);
    };

    updateInset();
    viewport.addEventListener('resize', updateInset);
    viewport.addEventListener('scroll', updateInset);
    return () => {
      viewport.removeEventListener('resize', updateInset);
      viewport.removeEventListener('scroll', updateInset);
      setKeyboardInset(0);
    };
  }, [fullscreen, isOpen]);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return undefined;

    const entryKey = window.history.state?.key;
    const dialog = {
      panel: panelRef.current,
      opener: document.activeElement,
      dismissForNativeBack: () => {
        if (nativeBackDismissRef.current) onCloseRef.current?.();
      }
    };
    dialogs.push(dialog);
    const isTop = () => dialogs[dialogs.length - 1] === dialog;
    const body = document.body;
    const html = document.documentElement;
    const existingLockCount = Number(body.getAttribute(MODAL_LOCK_COUNT_ATTR) || 0);
    const nextLockCount = existingLockCount + 1;
    const shouldApplyLock = lockScroll && existingLockCount === 0;
    const scrollY =
      typeof window !== 'undefined'
        ? window.scrollY || window.pageYOffset || 0
        : 0;

    if (lockScroll) {
      body.setAttribute(MODAL_LOCK_COUNT_ATTR, String(nextLockCount));
      const scrollbarWidth = Math.max(
        0,
        window.innerWidth - document.documentElement.clientWidth
      );
      if (shouldApplyLock) {
        const remember = (element, properties) => {
          const values = properties.map(key => [key, element.style[key]]);
          return () => { for (const [key, value] of values) element.style[key] = value; };
        };
        const restoreBody = remember(body, ['overflow', 'paddingRight', 'position', 'top', 'left', 'right',
          'width', 'overscrollBehavior', 'webkitOverflowScrolling']);
        const restoreHtml = remember(html, ['overflow', 'overscrollBehavior']);
        restorePageStyles = () => { restoreBody(); restoreHtml(); };
        body.setAttribute(MODAL_LOCK_SCROLL_Y_ATTR, String(scrollY));
        body.style.overflow = 'hidden';
        html.style.overflow = 'hidden';
        body.style.overscrollBehavior = 'none';
        html.style.overscrollBehavior = 'none';
        body.style.position = 'fixed';
        body.style.top = `-${scrollY}px`;
        body.style.left = '0';
        body.style.right = '0';
        body.style.width = '100%';
        body.style.webkitOverflowScrolling = 'auto';
        if (scrollbarWidth > 0) body.style.paddingRight = `${scrollbarWidth}px`;
      }
    }

    const onKeyDown = (event) => {
      if (!isTop() || event.defaultPrevented || !panelRef.current) return;
      if (event.key === 'Escape' && closeOnEscRef.current) {
        event.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== 'Tab') return;

      const focusables = getFocusableElements(panelRef.current);
      if (focusables.length === 0) {
        event.preventDefault();
        panelRef.current.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (!panelRef.current.contains(active) || active === panelRef.current) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    const raf = window.requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel || !isTop()) return;
      if (!panel.hasAttribute('aria-label') && !panel.hasAttribute('aria-labelledby')) {
        const heading = panel.querySelector('h1, h2, h3');
        if (heading) {
          if (!heading.id) heading.id = titleId;
          panel.setAttribute('aria-labelledby', heading.id);
        }
      }
      const autoFocusNode = panel.querySelector(initialFocusSelector);
      const focusables = getFocusableElements(panel);
      const target =
        (focusables.includes(autoFocusNode) && autoFocusNode) ||
        focusables[0] ||
        panel;
      target.focus();
    });

    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKeyDown);
      const restoreFocus = isTop();
      dialogs.splice(dialogs.indexOf(dialog), 1);
      for (const child of dialogs) {
        if (dialog.panel?.contains(child.opener)) child.opener = dialog.opener;
      }
      if (lockScroll) {
        const currentLockCount = Number(body.getAttribute(MODAL_LOCK_COUNT_ATTR) || 0);
        const remainingLockCount = Math.max(0, currentLockCount - 1);
        if (remainingLockCount > 0) {
          body.setAttribute(MODAL_LOCK_COUNT_ATTR, String(remainingLockCount));
        } else {
          body.removeAttribute(MODAL_LOCK_COUNT_ATTR);
          const storedScrollY = Number(body.getAttribute(MODAL_LOCK_SCROLL_Y_ATTR) || 0);
          body.removeAttribute(MODAL_LOCK_SCROLL_Y_ATTR);
          restorePageStyles?.();
          restorePageStyles = undefined;
          if (typeof window !== 'undefined') {
            window.requestAnimationFrame(() => {
              if (!body.hasAttribute(MODAL_LOCK_COUNT_ATTR) && window.history.state?.key === entryKey) {
                window.scrollTo(0, Number.isFinite(storedScrollY) ? storedScrollY : 0);
              }
            });
          }
        }
      }
      if (restoreFocus && dialog.opener?.isConnected) {
        dialog.opener.focus({ preventScroll: true });
      }
    };
  }, [isOpen, lockScroll, initialFocusSelector, titleId]);

  const panelStyle = useMemo(
    () =>
      fullscreen
        ? {
            height: '100dvh',
            maxHeight: '100dvh'
          }
        : {
            maxHeight: `calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 0.75rem - ${keyboardInset}px)`,
            height:
              mobileSheet && keyboardInset > 0
                ? `calc(100dvh - env(safe-area-inset-top, 0px) - ${keyboardInset}px)`
                : undefined,
            marginBottom: mobileSheet ? 'env(safe-area-inset-bottom, 0px)' : undefined
          },
    [fullscreen, mobileSheet, keyboardInset]
  );

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className={cx(
        'ui-modal-root fixed inset-0 z-[120] flex p-0 sm:p-4',
        rootLayoutClass,
        rootClassName
      )}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        className={cx(
          'ui-modal-backdrop glass-modal-backdrop absolute inset-0 transition-opacity',
          backdropClassName
        )}
        onClick={() => {
          if (closeOnBackdrop) onClose?.();
        }}
      />

      <div
        ref={panelRef}
        role={role}
        data-mobile-sheet={mobileSheet && !fullscreen || undefined}
        data-swipe-sheet={sheetGestureEnabled || undefined}
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        tabIndex={-1}
        style={panelStyle}
        className={cx(
          'ui-modal-panel glass-modal-panel relative z-[1] flex w-full flex-col overflow-hidden border border-neutral-200 bg-white/95 text-neutral-950 shadow-sm outline-none dark:border-neutral-800 dark:bg-neutral-950/95 dark:text-neutral-100',
          sizeClass,
          fullscreen ? 'rounded-none' : mobileSheet ? 'rounded-t-[28px] sm:rounded-2xl' : 'rounded-2xl',
          panelClassName
        )}
        onClick={(event) => event.stopPropagation()}
      >
        {sheetGestureEnabled ? <div className="hd-sheet-handle hidden" data-sheet-handle aria-hidden="true" /> : null}
        {children}
      </div>
    </div>,
    document.body
  );
}

export function BottomSheetModal(props) {
  return <BaseModal {...props} mobileSheet={true} />;
}

export function ModalHeader({
  title,
  subtitle,
  icon,
  onClose,
  closeLabel = 'Fermer',
  titleId,
  actions,
  className = ''
}) {
  return (
    <header
      className={cx(
        'ui-modal-header flex shrink-0 items-center justify-between gap-3 border-b border-neutral-200 px-4 pb-3 pt-4 sm:px-6 sm:pb-4 sm:pt-5 dark:border-neutral-800',
        className
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2.5">
          {icon ? (
            <span className="ui-card inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-neutral-700 dark:text-neutral-300">
              {icon}
            </span>
          ) : null}
          <h2 id={titleId} className="line-clamp-2 break-words text-base font-bold leading-snug sm:text-lg">
            {title}
          </h2>
        </div>
        {subtitle ? (
          <p className="mt-1 text-xs text-neutral-500 sm:text-sm dark:text-neutral-400">
            {subtitle}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {actions}
        {onClose ? (
          <button
            type="button"
            aria-label={closeLabel}
            onClick={onClose}
            className="ui-card inline-flex h-11 w-11 items-center justify-center rounded-xl text-neutral-600 transition hover:text-neutral-950 dark:text-neutral-300 dark:hover:text-white"
          >
              <XMarkIcon className="h-[18px] w-[18px]" />
          </button>
        ) : null}
      </div>
    </header>
  );
}

export function ModalBody({ className = '', children }) {
  return (
    <div
      className={cx(
        'ui-modal-body min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5',
        className
      )}
    >
      {children}
    </div>
  );
}

export function ModalFooter({ sticky = true, className = '', children }) {
  return (
    <footer
      className={cx(
        'ui-modal-footer shrink-0 border-t border-neutral-200 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pt-3 sm:px-6 sm:pb-4 dark:border-neutral-800',
        sticky
          ? 'sticky bottom-0 bg-white/86 dark:bg-neutral-950/86'
          : 'bg-transparent',
        className
      )}
    >
      {children}
    </footer>
  );
}
