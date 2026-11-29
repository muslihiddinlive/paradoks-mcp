// Umumiy yordamchilar (schema yasash, chiqish hajmi)
export const MAX_OUT = 20000;
export const s = (description) => ({ type: "string", description });
export const n = (description) => ({ type: "integer", description });
export const o = (description) => ({ type: "object", description });
export const confirmP = { type: "boolean", description: "FAQAT foydalanuvchi ruxsat bergach true" };
export function needConfirm(a, what) {
  if (a.confirm !== true) throw new Error(`TASDIQ KERAK: ${what}. Foydalanuvchidan aniq ruxsat so'rang, keyin confirm:true bilan qayta chaqiring.`);
}
