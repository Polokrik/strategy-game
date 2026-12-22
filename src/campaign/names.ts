import { type Both, type Lang, lang, pick } from "../i18n";
import { type FactionId, PROVINCES, type ProvinceId } from "./france";

/** Noms et textes de la campagne de France dans les deux langues. Les noms français viennent de la carte (france.json). */

const PROVINCE_EN: Record<ProvinceId, string> = {
  "flandre-artois": "Flanders-Artois",
  picardie: "Picardy",
  normandie: "Normandy",
  bretagne: "Brittany",
  maine: "Maine",
  "anjou-touraine": "Anjou-Touraine",
  poitou: "Poitou",
  saintonge: "Saintonge",
  gascogne: "Gascony",
  guyenne: "Guyenne",
  languedoc: "Languedoc",
  limousin: "Limousin",
  auvergne: "Auvergne",
  berry: "Berry",
  orleanais: "Orléanais",
  "ile-de-france": "Île-de-France",
  champagne: "Champagne",
  lorraine: "Lorraine",
  alsace: "Alsace",
  bourgogne: "Burgundy",
  "franche-comte": "Franche-Comté",
  lyonnais: "Lyonnais",
  savoie: "Savoy",
  dauphine: "Dauphiné",
  provence: "Provence",
  corse: "Corsica",
};
export const provinceName = (id: ProvinceId): string => (lang() === "en" ? (PROVINCE_EN[id] ?? PROVINCES[id].name) : PROVINCES[id].name);

interface FactionText {
  /** en début de phrase */
  name: string;
  /** en milieu de phrase */
  mid: string;
  /** « prise … » / « taken from … » */
  from: string;
  /** 1 : singulier, 2 : pluriel (accord du verbe) */
  pl: 1 | 2;
}
const FACTION_TEXT: Record<Lang, Record<FactionId, FactionText>> = {
  fr: {
    crown: { name: "La Couronne", mid: "la Couronne", from: "à la Couronne", pl: 1 },
    plantagenets: { name: "Les Plantagenêts", mid: "les Plantagenêts", from: "aux Plantagenêts", pl: 2 },
    flandre: { name: "Le comté de Flandre", mid: "le comté de Flandre", from: "au comté de Flandre", pl: 1 },
    empire: { name: "Le Saint-Empire", mid: "le Saint-Empire", from: "au Saint-Empire", pl: 1 },
    toulouse: { name: "Le comté de Toulouse", mid: "le comté de Toulouse", from: "au comté de Toulouse", pl: 1 },
    bourgogne: { name: "Le duché de Bourgogne", mid: "le duché de Bourgogne", from: "au duché de Bourgogne", pl: 1 },
    champagne: { name: "Le comté de Champagne", mid: "le comté de Champagne", from: "au comté de Champagne", pl: 1 },
    neutral: { name: "Des seigneurs indépendants", mid: "des seigneurs indépendants", from: "à des seigneurs indépendants", pl: 2 },
  },
  en: {
    crown: { name: "The Crown", mid: "the Crown", from: "the Crown", pl: 1 },
    plantagenets: { name: "The Plantagenets", mid: "the Plantagenets", from: "the Plantagenets", pl: 2 },
    flandre: { name: "The County of Flanders", mid: "the County of Flanders", from: "the County of Flanders", pl: 1 },
    empire: { name: "The Holy Roman Empire", mid: "the Holy Roman Empire", from: "the Holy Roman Empire", pl: 1 },
    toulouse: { name: "The County of Toulouse", mid: "the County of Toulouse", from: "the County of Toulouse", pl: 1 },
    bourgogne: { name: "The Duchy of Burgundy", mid: "the Duchy of Burgundy", from: "the Duchy of Burgundy", pl: 1 },
    champagne: { name: "The County of Champagne", mid: "the County of Champagne", from: "the County of Champagne", pl: 1 },
    neutral: { name: "Independent lords", mid: "independent lords", from: "independent lords", pl: 2 },
  },
};
export const factionText = (id: FactionId): FactionText => FACTION_TEXT[lang()][id];

const HISTORY_EN: Record<ProvinceId, string> = {
  "ile-de-france": "The original royal domain of the Capetians.",
  orleanais: "In the royal domain since Hugh Capet.",
  berry: "The viscounty of Bourges, acquired by Philip I.",
  picardie: "Amiénois and Vermandois pass to Philip Augustus.",
  normandie: "Conquered by Philip Augustus from King John.",
  "anjou-touraine": "Anjou and Touraine are taken from the Plantagenets.",
  maine: "Conquered together with Anjou.",
  poitou: "Taken in 1204, confirmed by Louis VIII in 1224.",
  auvergne: "Conquered by Philip Augustus; united for good in 1531.",
  saintonge: "Victory at Taillebourg, under Saint Louis.",
  languedoc: "Inherited from the County of Toulouse, after the Albigensian Crusade.",
  champagne: "Marriage of Philip the Fair to Joan of Navarre.",
  lyonnais: "Treaty of Vienne: Lyon passes to the Crown.",
  dauphine: "Humbert II cedes the Dauphiné; the king's son becomes the Dauphin.",
  limousin: "Won back from the English.",
  guyenne: "End of the Hundred Years' War (Castillon).",
  gascogne: "End of the Hundred Years' War (Castillon).",
  bourgogne: "On the death of Charles the Bold.",
  provence: "Bequeathed by Charles of Maine to Louis XI.",
  bretagne: "Perpetual union of the Duchy of Brittany with France.",
  alsace: "Peace of Westphalia; Strasbourg in 1681.",
  "flandre-artois": "Artois ceded by the Treaty of the Pyrenees; Walloon Flanders follows (1668–1678).",
  "franche-comte": "Conquered by Louis XIV (Treaty of Nijmegen).",
  lorraine: "On the death of Stanisław Leszczyński.",
  corse: "Ceded by Genoa (Treaty of Versailles).",
  savoie: "Treaty of Turin.",
};
export const historyNote = (id: ProvinceId, french: string): string => (lang() === "en" ? (HISTORY_EN[id] ?? french) : french);

export const STYLE_NAMES: Record<"aggressive" | "defensive" | "opportunist", Both> = {
  aggressive: { fr: "agressifs", en: "aggressive" },
  defensive: { fr: "défensifs", en: "defensive" },
  opportunist: { fr: "opportunistes", en: "opportunist" },
};
export { pick };
