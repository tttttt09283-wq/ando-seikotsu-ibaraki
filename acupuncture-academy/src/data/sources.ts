import type { Source } from "./types";

/**
 * 出典一覧。
 * checked=false は「本アプリの教材作成時に原典との逐語照合が未了」であることを示す。
 * 監修者が原典（版・ページ）を確認したら checked=true とし、note に版・頁を記入する。
 */
export const sources: Source[] = [
  {
    id: "who2008",
    title: "WHO Standard Acupuncture Point Locations in the Western Pacific Region",
    publisher: "World Health Organization, Western Pacific Region",
    year: "2008",
    note: "経穴の部位・コード表記の基準。日本語訳『WHO/WPRO標準経穴部位 日本語公式版』（医道の日本社）。版・頁の照合は未了。",
    checked: false,
  },
  {
    id: "jp-textbook-points",
    title: "新版 経絡経穴概論（第2版）",
    publisher: "東洋療法学校協会 編／教科書執筆小委員会 著（医道の日本社）",
    note: "国内養成校の標準教科書。取穴法・要穴分類の照合先。版・頁の照合は未了。",
    checked: false,
  },
  {
    id: "jp-textbook-basic",
    title: "新版 東洋医学概論",
    publisher: "東洋療法学校協会 編／教科書執筆小委員会 著（医道の日本社）",
    note: "経絡の概念・構成・流注の照合先。版・頁の照合は未了。",
    checked: false,
  },
  {
    id: "jsam-who-history",
    title: "WHO経穴部位国際標準化の経緯と今後（全日本鍼灸学会雑誌 57巻5号）",
    publisher: "全日本鍼灸学会",
    note: "WHO 経穴部位国際標準化の経緯。361穴・2006年つくば会議の記述の照合先（抄録のみ確認、本文は要確認）。",
    checked: false,
  },
  {
    id: "jsam-2006-ws",
    title: "第55回全日本鍼灸学会学術大会ワークショップ報告（全日本鍼灸学会雑誌 56巻5号, 2006）",
    publisher: "全日本鍼灸学会",
    note: "361穴と日本で教育されてきた354穴の差（7穴）に関する記述の照合先（抄録のみ確認）。",
    checked: false,
  },
  {
    id: "mhlw-6",
    title: "厚生労働省 指定難病 6 パーキンソン病（概要・診断基準・重症度分類）",
    publisher: "厚生労働省",
    note: "医療費助成の目安（ホーン・ヤール3度以上かつ生活機能障害度2度以上）の照合先（検索結果での確認のみ。本文は要確認）",
    checked: false,
  },
  {
    id: "jsn-pd-2018",
    title: "パーキンソン病診療ガイドライン2018",
    publisher: "日本神経学会 監修（医学書院）",
    note: "治療・運動合併症の照合先。より新しい版の有無は日本神経学会の公開情報で確認する（要確認）",
    checked: false,
  },
  {
    id: "mds-pd-2015",
    title: "Postuma RB, et al. MDS clinical diagnostic criteria for Parkinson's disease. Mov Disord. 2015;30:1591-1601.",
    note: "パーキンソニズム＝運動緩慢＋（静止時振戦または筋強剛）の定義（要確認）",
    checked: false,
  },
  {
    id: "rct-pd-sleep-2024",
    title: "パーキンソン病の睡眠に対する鍼と偽鍼の無作為化比較試験（JAMA Network Open, 2024, PMC11208974）",
    note: "78例。睡眠の尺度（PDSS）が本物の鍼・偽鍼の両群で改善と報告。偽鍼の特許に関する利益相反の記載あり（要確認）",
    checked: false,
  },
  {
    id: "review-pd-nonmotor-2022",
    title: "パーキンソン病の非運動症状に対する鍼のレビュー（2022, PMC9582755）",
    note: "便秘・疲労・睡眠などの試験をまとめたもの。小規模な試験が多く、質の高い大規模試験が必要とされる（要確認）",
    checked: false,
  },
  {
    id: "nanbyou-53",
    title: "難病情報センター「シェーグレン症候群（指定難病53）」",
    publisher: "難病医学研究財団／難病情報センター",
    note: "疾患の概要・疫学（男女比・好発年齢・推定患者数）・症状・経過の照合先。https://www.nanbyou.or.jp/entry/111（検索結果での確認のみ。本文は要確認）",
    checked: false,
  },
  {
    id: "mhlw-53",
    title: "厚生労働省 指定難病 53 シェーグレン症候群（概要・診断基準等）",
    publisher: "厚生労働省",
    note: "一次性・二次性、腺型・腺外型、腺外症状の一覧、診断基準の照合先（検索結果での確認のみ。本文は要確認）",
    checked: false,
  },
  {
    id: "acr-eular-2016",
    title: "Shiboski CH, et al. 2016 ACR/EULAR Classification Criteria for Primary Sjögren's Syndrome. Arthritis Rheumatol / Ann Rheum Dis. 2017.",
    note: "分類基準（口唇腺生検のフォーカススコア・抗SS-A抗体が各3点、眼表面染色・シルマー試験・安静時唾液量が各1点、合計4点以上）。PubMed 27785888 ほか（要確認）",
    checked: false,
  },
  {
    id: "rct-pss-2022",
    title: "Efficacy and Safety of Acupuncture on Symptomatic Improvement in Primary Sjögren's Syndrome: A Randomized Controlled Trial. Front Med. 2022;9:878218.",
    note: "原発性シェーグレン症候群120例の偽鍼対照 RCT。主要評価項目で偽鍼との有意差なし（28.33% 対 31.66%、P=0.705）。一部の副次評価（唾液量など）で群間差の報告（要確認）",
    checked: false,
  },
  {
    id: "review-xerostomia-2018",
    title: "鍼と口腔乾燥症（xerostomia）の系統的レビュー（2018, PMC5811978）",
    note: "無作為化比較試験10件を含むが質が低く、結論は確定していないとされる（要確認）",
    checked: false,
  },
  {
    id: "lingshu-jingmai",
    title: "『霊枢』経脈篇（第10）",
    note: "十二経脈の流注・是動病・所生病の古典的記載。現代語訳は教科書に準拠予定。",
    checked: false,
  },
  {
    id: "zhenjiu-daquan",
    title: "『鍼灸大全』（明・徐鳳）八法交会八穴",
    note: "八脈交会穴とその主治部位（例：公孫・内関＝心・胸・胃）の古典的記載。原文照合は未了。",
    checked: false,
  },
  {
    id: "cochrane-pc6-2015",
    title: "Lee A, Chan SKC, Fan LTY. Stimulation of the wrist acupuncture point PC6 for preventing postoperative nausea and vomiting. Cochrane Database Syst Rev. 2015;(11):CD003281.",
    note: "PC6刺激と術後悪心・嘔吐に関する系統的レビュー。結論の要約は原著で要確認。",
    checked: false,
  },
  {
    id: "anatomy-general",
    title: "局所解剖の一般的記載（解剖学教科書）",
    note: "経穴部位の局所解剖は解剖学教科書・経穴解剖書での照合が必要。個体差がある。",
    checked: false,
  },
  {
    id: "app-original",
    title: "本アプリ編集部による教育用構成（未監修）",
    note: "学習用に構成した説明・図解・架空症例。専門家の監修前の内容。",
    checked: false,
  },
];

export const sourceMap = Object.fromEntries(sources.map((s) => [s.id, s]));
