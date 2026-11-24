import React, { useState } from 'react';
import { Delete } from 'lucide-react';

interface CalculatorAppProps {
  dark: boolean;
}

export const CalculatorApp: React.FC<CalculatorAppProps> = ({ dark }) => {
  const [expr, setExpr] = useState('0');
  const [history, setHistory] = useState<string>('');

  const press = (val: string) => {
    if (val === 'C') {
      setExpr('0');
      setHistory('');
      return;
    }
    if (val === 'DEL') {
      setExpr((prev) => (prev.length <= 1 ? '0' : prev.slice(0, -1)));
      return;
    }
    if (val === '=') {
      try {
        const sanitized = expr.replace(/[^0-9+\-*/().%]/g, '');
        if (!sanitized) return;
        const result = Function(`"use strict"; return (${sanitized})`)();
        if (typeof result === 'number' && Number.isFinite(result)) {
          setHistory(expr);
          setExpr(String(Number(result.toFixed(8))));
        } else {
          setExpr('Error');
        }
      } catch {
        setExpr('Error');
      }
      return;
    }

    setExpr((prev) => {
      if (prev === '0' || prev === 'Error') {
        return /[+\-*/%]/.test(val) ? `0${val}` : val;
      }
      return prev + val;
    });
  };

  const keys = [
    ['C', '(', ')', '/'],
    ['7', '8', '9', '*'],
    ['4', '5', '6', '-'],
    ['1', '2', '3', '+'],
    ['0', '.', 'DEL', '='],
  ];

  return (
    <div className={`h-full flex flex-col justify-between p-3.5 ${dark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'}`}>
      <div className="pt-4 pb-2 text-right px-1">
        <div className="h-5 text-xs font-mono text-slate-500 truncate">{history}</div>
        <div className="text-3xl font-semibold font-mono tabular-nums tracking-tight truncate mt-1">
          {expr}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-2">
        {keys.flat().map((k) => {
          const isOp = ['/', '*', '-', '+', '='].includes(k);
          const isEquals = k === '=';
          return (
            <button
              key={k}
              type="button"
              onClick={() => press(k)}
              className={`h-12 rounded-xl font-medium text-sm flex items-center justify-center transition-transform active:scale-95 ${
                isEquals
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                  : isOp
                    ? dark
                      ? 'bg-slate-800 text-emerald-400 hover:bg-slate-700'
                      : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                    : k === 'C'
                      ? dark
                        ? 'bg-slate-800 text-amber-400 hover:bg-slate-700'
                        : 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                      : dark
                        ? 'bg-slate-900 text-slate-100 border border-slate-800 hover:bg-slate-800'
                        : 'bg-white text-slate-900 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              {k === 'DEL' ? <Delete className="w-4 h-4" /> : k}
            </button>
          );
        })}
      </div>
    </div>
  );
};
