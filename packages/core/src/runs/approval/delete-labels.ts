/**
 * Whether a page control's own label says pressing it deletes something, in each language the app
 * ships in. Read while "Allow all" is on, so a person still approves a delete made by clicking.
 * It judges only the words: an icon without a name, or a site's own wording, can say nothing.
 */

/** Whole words. */
const WORDS = new Set([
  ...["trash", "elimina", "borra", "borrar", "quitar", "supprime", "retirer", "enlever", "jeter"],
  ...["cancella", "scarta", "wis", "wissen", "sil", "silin", "kosz", "kosza", "buang", "gỡ"],
  ...["убрать", "прибрати", "डिलीट", "ट्रैश", "मिटा", "हटा", "मिटाना", "हटाना", "निकालें"],
]);

/** Word beginnings, so a verb's other endings match too. */
const STEMS = [
  // English
  ...["delet", "remov", "eras", "purg", "wipe", "destroy", "discard", "uninstall"],
  // German, Dutch
  ...["lösch", "loesch", "entfern", "papierkorb", "verwerf", "vernicht", "deinstall"],
  ...["verwijder", "prullenbak", "weggooi", "verwerp"],
  // Spanish, Portuguese, Italian, French
  ...["elimin", "suprim", "papeler", "descart", "desinstal", "exclui", "exclua", "apag", "remova"],
  ...["lixeira", "cancellar", "cestin", "disinstall", "supprim", "effac", "corbeill", "désinstall"],
  // Polish, Russian, Ukrainian, Turkish
  ...["usuń", "usun", "usuw", "skasuj", "kasuj", "odrzuć"],
  ...["удали", "удаля", "удаление", "стереть", "сотри", "видали", "видаля", "видалення", "вилуч"],
  ...["стерти", "silme", "kaldır", "çöp"],
  // Indonesian, Hindi, Arabic, Hebrew
  ...["hapus", "menghapus", "singkirkan", "sampah", "हटाए", "मिटाए"],
  ...["حذف", "احذف", "الحذف", "إزال", "أزل", "المهملات", "محو"],
  ...["מחק", "מחיק", "למחוק", "הסר", "להסיר", "אשפה", "לאשפה", "השלך"],
];

/** Anywhere in the label: phrases, and languages written without spaces between words. */
const PARTS = [
  // "Bin" and the Russian and Ukrainian words for it also name a shopping cart, so only as a phrase.
  ...["move to bin", "move to the bin", "empty bin", "empty the bin", "put in bin"],
  ...["переместить в корзину", "очистить корзину", "перемістити до кошика", "очистити кошик"],
  ...["clear all", "clear history", "clear data", "clear browsing", "clear conversation"],
  ...["clear chat", "close account", "close my account", "close your account"],
  ...["deactivate account", "deactivate my account", "deactivate your account"],
  ...["thùng rác", "loại bỏ", "xóa", "xoá", "ลบ", "เอาออก", "นำออก", "ถังขยะ"],
  ...[
    "削除",
    "消去",
    "抹消",
    "破棄",
    "ゴミ箱",
    "ごみ箱",
    "삭제",
    "제거",
    "지우기",
    "휴지통",
    "폐기",
  ],
  ...["删除", "刪除", "移除", "清空", "抹掉", "抹除", "销毁", "銷毀", "废纸篓", "回收站", "回收筒"],
  ...["垃圾桶", "捨棄", "丢弃", "丟棄"],
];

/** Taking a filter, a code or a cart line off a page is not a delete. */
const NOT_A_DELETE =
  /^remove\b.*(?:\b(?:filters?|coupon|promo|discount|voucher|highlight|formatting)\b|\bfrom (?:the |your |my )?(?:cart|bag|basket|favou?rites|wish ?list|watchlist)\b)/;

/** Past this a name is page content, such as a mail's row, that only starts with a control's word. */
const CONTROL_LABEL_LENGTH = 60;

export function labelDeletes(label: string): boolean {
  const text = label
    .normalize("NFC")
    .toLocaleLowerCase("en")
    // What lowercasing leaves of a Turkish capital İ.
    .replace(/\u0307/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text || NOT_A_DELETE.test(text)) return false;
  const long = text.length > CONTROL_LABEL_LENGTH;
  const words = text.split(/[^\p{L}\p{M}]+/u).filter(Boolean);
  return (
    (long ? words.slice(0, 2) : words).some(
      (word) =>
        // "Deleted items" and "Recently deleted" open a folder.
        word !== "deleted" &&
        word !== "removed" &&
        (WORDS.has(word) || STEMS.some((stem) => word.startsWith(stem))),
    ) || PARTS.some((part) => (long ? text.slice(0, 20) : text).includes(part))
  );
}
