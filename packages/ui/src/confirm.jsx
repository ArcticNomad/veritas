import { createContext, useCallback, useContext, useRef, useState } from 'react';
import { Modal, Field } from './ui.jsx';

const Ctx = createContext(null);

/**
 * Promise-based replacement for window.confirm / window.prompt.
 *   const ok = await confirm({ title, body, confirmLabel, danger })
 *   const value = await confirm({ title, input: { label, defaultValue, type } })  // null if cancelled
 */
export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null);
  const [value, setValue] = useState('');
  const resolver = useRef(null);

  const confirm = useCallback((opts) => new Promise((resolve) => {
    resolver.current = resolve;
    setValue(opts.input?.defaultValue ?? '');
    setState(opts);
  }), []);

  const close = (result) => {
    resolver.current?.(result);
    resolver.current = null;
    setState(null);
  };
  const ok = () => close(state?.input ? value : true);
  const cancel = () => close(state?.input ? null : false);

  return (
    <Ctx.Provider value={confirm}>
      {children}
      <Modal
        open={!!state}
        onClose={cancel}
        title={state?.title || 'Are you sure?'}
        footer={<>
          <button className="btn-ghost" onClick={cancel}>Cancel</button>
          <button className={state?.danger ? 'btn-danger' : 'btn-primary'} disabled={state?.input?.required && !String(value).trim()} onClick={ok}>
            {state?.confirmLabel || 'Confirm'}
          </button>
        </>}
      >
        {state?.body && <p className="text-sm text-stone-700">{state.body}</p>}
        {state?.input && (
          <form onSubmit={(e) => { e.preventDefault(); ok(); }} className={state.body ? 'mt-4' : ''}>
            <Field label={state.input.label}>
              {state.input.multiline
                ? <textarea className="input min-h-24" autoFocus value={value} onChange={(e) => setValue(e.target.value)} />
                : <input className="input" autoFocus type={state.input.type || 'text'} min={state.input.min} max={state.input.max} value={value} onChange={(e) => setValue(e.target.value)} />}
            </Field>
          </form>
        )}
      </Modal>
    </Ctx.Provider>
  );
}

export const useConfirm = () => useContext(Ctx);
