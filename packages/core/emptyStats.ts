/** A figure that says "nothing yet": blank, or only zeros with a currency mark, a fraction, a percent ("0", "0/0", "$0.00", "0%"). */
export const emptyFigure = (v: string): boolean => /^[^\p{L}\p{N}]*0*([.,]0*)?(\s*\/\s*0*([.,]0*)?)?\s*%?[^\p{L}\p{N}]*$/u.test(v.trim()) && !/[1-9]/.test(v);
