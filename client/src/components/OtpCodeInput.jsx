import React, { useRef } from 'react';

/**
 * 6 ô nhập mã OTP chuyên dụng:
 * - Hỗ trợ nhập từng số, Backspace lùi ô, dán cả chuỗi 6 số và autofill one-time-code trên iOS/Android
 */
export default function OtpCodeInput({ value = '', onChange, disabled = false }) {
  const inputRefs = useRef([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] || '');

  const updateAt = (index, nextChar) => {
    const arr = Array.from({ length: 6 }, (_, i) => value[i] || '');
    arr[index] = nextChar;
    onChange(arr.join('').slice(0, 6));
  };

  const handleChange = (index, e) => {
    const raw = String(e.target.value || '').replace(/\D/g, '');
    if (!raw) {
      updateAt(index, '');
      return;
    }

    // Trường hợp autofill iOS/Android điền toàn bộ 6 số vào 1 ô
    if (raw.length > 1) {
      const next = raw.slice(0, 6);
      onChange(next);
      const focusIdx = Math.min(5, next.length - 1);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    updateAt(index, raw);
    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index, e) => {
    if (e.key === 'Backspace') {
      if (digits[index]) {
        updateAt(index, '');
      } else if (index > 0) {
        updateAt(index - 1, '');
        inputRefs.current[index - 1]?.focus();
      }
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e) => {
    const pasted = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6);
    if (pasted) {
      e.preventDefault();
      onChange(pasted);
      const focusIdx = Math.min(5, Math.max(0, pasted.length - 1));
      inputRefs.current[focusIdx]?.focus();
    }
  };

  return (
    <div className="flex items-center justify-center gap-2 sm:gap-2.5" onPaste={handlePaste}>
      {digits.map((digit, idx) => (
        <input
          key={idx}
          ref={(el) => {
            inputRefs.current[idx] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={idx === 0 ? 'one-time-code' : 'off'}
          maxLength={6}
          disabled={disabled}
          value={digit}
          onChange={(e) => handleChange(idx, e)}
          onKeyDown={(e) => handleKeyDown(idx, e)}
          aria-label={`Chữ số OTP thứ ${idx + 1}`}
          className="w-10 h-12 sm:w-12 sm:h-13 text-center text-lg sm:text-xl font-bold font-mono rounded-xl border cw-border cw-surface-secondary cw-text-main focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition disabled:opacity-50"
        />
      ))}
    </div>
  );
}
