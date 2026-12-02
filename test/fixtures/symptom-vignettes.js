// 症状の当てはまり（近い症状パターン）の精度を測るための「典型的な症例」（架空・教科書的な特徴から作成）
// expect：いちばん近いと判定されてほしい状態（symptom-logic.js の CONDITIONS の id）
// 出典の考え方：腰痛診療ガイドライン2019（非特異的腰痛が多い・期間で急性/亜急性/慢性）、腱板断裂は60代に多い、
// 変形性膝関節症は年齢とともに増え女性に多い（ROAD研究）、有訴者率は腰痛・肩こりが上位（国民生活基礎調査）など。
// 回答のキーは freepass-logic.js の質問の id（detail は部位ごとの「当てはまるものを全部」）
export const VIGNETTES = [
  // ---- 首・肩 ----
  { name: "デスクワークの首こり", expect: "stiff_neck", a: { region: "neck_shoulder", age: "20s", sex: "female", symptom: "stiff", desk: "gt5", detail: ["headache"], onset: "1y", cause: "none" } },
  { name: "肩こり（家事・パソコン）", expect: "shoulder_stiff", a: { region: "neck_shoulder", age: "40s", sex: "female", symptom: "stiff", desk: "2to5", detail: [], onset: "1y", cause: "none" } },
  { name: "寝違え", expect: "neck_sprain", a: { region: "neck_shoulder", age: "40s", sex: "male", symptom: "move", desk: "lt2", detail: ["turn"], onset: "1w", cause: "sleep" } },
  { name: "頚椎からの腕のしびれ", expect: "cervical_radic", a: { region: "neck_shoulder", age: "40s", sex: "male", symptom: "numb", numb_side: "one", desk: "2to5", detail: ["radiate", "lookup"], onset: "3m", cause: "none" } },
  { name: "五十肩（結帯・夜間痛）", expect: "frozen", a: { region: "neck_shoulder", age: "40s", sex: "female", symptom: "arm", desk: "lt2", detail: ["night", "behind", "armup"], onset: "3m", cause: "none" } },
  { name: "腱板損傷（60代・力が入らない）", expect: "rotator", a: { region: "neck_shoulder", age: "60s", sex: "male", symptom: "arm", desk: "lt2", detail: ["armup", "weak", "night"], onset: "1m", cause: "lifting" } },
  { name: "投球でのインピンジメント", expect: "impinge", a: { region: "neck_shoulder", age: "u20", sex: "male", symptom: "arm", desk: "lt2", detail: ["armup", "click"], onset: "1m", cause: "sports" } },
  { name: "胸郭出口（なで肩・腕を上げてしびれ）", expect: "tos", a: { region: "neck_shoulder", age: "20s", sex: "female", symptom: "numb", numb_side: "one", desk: "gt5", detail: ["armup"], onset: "3m", cause: "none" } },
  { name: "むち打ち", expect: "whiplash", a: { region: "neck_shoulder", age: "20s", sex: "male", symptom: "move", desk: "lt2", detail: ["turn", "headache"], onset: "1w", cause: "traffic" } },
  // ---- 腰 ----
  { name: "慢性腰痛（立ち仕事・重だるい）", expect: "chronic_lbp", a: { region: "low_back", age: "40s", sex: "male", symptom: "sit", detail: [], onset: "1y", cause: "none" } },
  { name: "ぎっくり腰", expect: "acute_lbp", a: { region: "low_back", age: "40s", sex: "male", symptom: "flex", detail: ["flex"], onset: "1w", cause: "lifting" } },
  { name: "椎間板ヘルニア（30代・脚に放散・座ると悪化）", expect: "disc_hernia", a: { region: "low_back", age: "20s", sex: "male", symptom: "leg", numb_side: "one", walk_rest: "no", detail: ["flex", "sit", "cough"], onset: "1m", cause: "lifting" } },
  { name: "脊柱管狭窄（70代・間欠跛行）", expect: "stenosis", a: { region: "low_back", age: "60s", sex: "male", symptom: "leg", numb_side: "one", walk_rest: "yes", detail: ["extend"], onset: "6m", cause: "none" } },
  { name: "椎間関節性（反ると痛い）", expect: "facet", a: { region: "low_back", age: "40s", sex: "male", symptom: "extend", detail: ["extend", "morning", "point"], onset: "3m", cause: "none" } },
  { name: "仙腸関節（産後）", expect: "si_joint", a: { region: "low_back", age: "20s", sex: "female", pregnant: "yes", symptom: "sit", detail: ["sit", "start", "point"], onset: "3m", cause: "none" } },
  // ---- 背中 ----
  { name: "背中の筋膜性の痛み", expect: "back_myofascial", a: { region: "back", age: "40s", sex: "female", symptom: "stiff", desk: "gt5", detail: ["point", "move"], onset: "6m", cause: "none" } },
  { name: "肋間神経痛", expect: "intercostal", a: { region: "back", age: "40s", sex: "male", symptom: "breath", desk: "lt2", detail: ["breath", "rib"], onset: "1w", cause: "none" } },
  // ---- 股関節・お尻 ----
  { name: "変形性股関節症（女性・60代）", expect: "hip_oa", a: { region: "hip", age: "60s", sex: "female", symptom: "walk", weight_bear: "pain", detail: ["start", "stairs"], onset: "1y", cause: "none" } },
  { name: "梨状筋症候群（座るとお尻〜脚）", expect: "piriformis", a: { region: "hip", age: "40s", sex: "male", symptom: "leg", numb_side: "one", weight_bear: "ok", detail: ["sit", "radiate", "point"], onset: "3m", cause: "none" } },
  // ---- 膝 ----
  { name: "変形性膝関節症（60代女性）", expect: "knee_oa", a: { region: "knee", age: "60s", sex: "female", symptom: "stairs", weight_bear: "pain", detail: ["stairs", "start"], onset: "1y", cause: "none" } },
  { name: "半月板損傷（ひねって引っかかる）", expect: "meniscus", a: { region: "knee", age: "20s", sex: "male", symptom: "lock", weight_bear: "pain", detail: ["lock", "swell"], onset: "1m", cause: "sports" } },
  { name: "靭帯損傷（スポーツでぐらつく）", expect: "knee_ligament", a: { region: "knee", age: "20s", sex: "male", symptom: "lock", weight_bear: "pain", detail: ["unstable", "swell"], onset: "1w", cause: "trauma" } },
  { name: "鵞足炎（膝の内側の下）", expect: "pes", a: { region: "knee", age: "40s", sex: "female", symptom: "stairs", weight_bear: "ok", detail: ["inner"], onset: "3m", cause: "sports" } },
  { name: "ジャンパー膝（10代）", expect: "jumper", a: { region: "knee", age: "u20", sex: "male", symptom: "stairs", weight_bear: "ok", detail: ["below"], onset: "1m", cause: "sports" } },
  // ---- 足首・足 ----
  { name: "足首の捻挫", expect: "ankle_sprain", a: { region: "ankle", age: "20s", sex: "female", symptom: "sprain", weight_bear: "pain", detail: ["swell"], onset: "1w", cause: "trauma" } },
  { name: "足底腱膜炎（朝の一歩目）", expect: "plantar", a: { region: "ankle", age: "40s", sex: "female", symptom: "heel", weight_bear: "pain", detail: ["heel"], onset: "3m", cause: "none" } },
  { name: "アキレス腱炎（ランナー）", expect: "achilles", a: { region: "ankle", age: "40s", sex: "male", symptom: "heel", weight_bear: "ok", detail: ["achilles"], onset: "1m", cause: "sports" } },
  { name: "外反母趾", expect: "bunion", a: { region: "ankle", age: "40s", sex: "female", symptom: "toe", weight_bear: "ok", detail: ["toe"], onset: "1y", cause: "none" } },
  // ---- 肘・手 ----
  { name: "テニス肘（家事・つかむと痛い）", expect: "tennis", a: { region: "hand", age: "40s", sex: "female", symptom: "elbow", detail: ["grip"], onset: "3m", cause: "sports" } },
  { name: "ドケルバン（産後・親指側）", expect: "dequervain", a: { region: "hand", age: "20s", sex: "female", pregnant: "yes", symptom: "wrist", detail: ["thumb", "grip"], onset: "1m", cause: "none" } },
  { name: "ばね指", expect: "trigger", a: { region: "hand", age: "40s", sex: "female", symptom: "finger", detail: ["lock", "morning"], onset: "3m", cause: "none" } },
  { name: "手根管症候群（夜間のしびれ）", expect: "carpal", a: { region: "hand", age: "40s", sex: "female", symptom: "numb", numb_side: "one", detail: ["night"], onset: "3m", cause: "none" } },
  // ---- 頭痛 ----
  { name: "緊張型頭痛", expect: "tension_ha", a: { region: "head", age: "40s", sex: "female", symptom: "band", desk: "gt5", head_freq: "daily", detail: ["band", "neck"], onset: "1y" } },
  { name: "片頭痛", expect: "migraine", a: { region: "head", age: "20s", sex: "female", symptom: "pulse", desk: "2to5", head_freq: "rare", detail: ["pulse", "nausea"], onset: "1y" } },
  // ---- 紛らわしい例（似た状態との区別） ----
  { name: "肩こりの人がたまに腕もだるい（しびれなし）", expect: "shoulder_stiff", a: { region: "neck_shoulder", age: "40s", sex: "female", symptom: "stiff", desk: "gt5", detail: ["headache"], onset: "1y", cause: "none" } },
  { name: "60代の腰痛・脚のしびれなし", expect: "chronic_lbp", a: { region: "low_back", age: "60s", sex: "female", symptom: "flex", detail: ["morning"], onset: "1y", cause: "none" } },
  { name: "40代の膝・階段（女性・スポーツなし）", expect: "knee_oa", a: { region: "knee", age: "40s", sex: "female", symptom: "stairs", weight_bear: "ok", detail: ["stairs", "start"], onset: "6m", cause: "none" } },
];

// 調整に使っていない確認用の症例（重みを決めたあとに作成。ここに合わせて重みを変えない）
export const HOLDOUT = [
  { name: "50代女性・肩が上がらず夜痛む", expect: "frozen", a: { region: "neck_shoulder", age: "40s", sex: "female", symptom: "arm", desk: "lt2", detail: ["night", "armup"], onset: "6m", cause: "none" } },
  { name: "70代男性・重い物のあと腕が上がらない", expect: "rotator", a: { region: "neck_shoulder", age: "60s", sex: "male", symptom: "arm", desk: "lt2", detail: ["weak", "armup"], onset: "1m", cause: "lifting" } },
  { name: "30代男性・朝起きたら首が回らない", expect: "neck_sprain", a: { region: "neck_shoulder", age: "20s", sex: "male", symptom: "move", desk: "2to5", detail: ["turn"], onset: "1w", cause: "sleep" } },
  { name: "50代男性・上を向くと腕がしびれる", expect: "cervical_radic", a: { region: "neck_shoulder", age: "40s", sex: "male", symptom: "numb", numb_side: "one", desk: "lt2", detail: ["lookup", "radiate"], onset: "6m", cause: "none" } },
  { name: "看護師・肩こりと頭痛", expect: "shoulder_stiff", a: { region: "neck_shoulder", age: "20s", sex: "female", symptom: "stiff", desk: "lt2", detail: ["headache"], onset: "1y", cause: "none" } },
  { name: "引越しで腰を痛めた（2日前）", expect: "acute_lbp", a: { region: "low_back", age: "20s", sex: "male", symptom: "flex", detail: ["flex", "start"], onset: "1w", cause: "lifting" } },
  { name: "70代女性・歩くと脚がしびれ休むと楽", expect: "stenosis", a: { region: "low_back", age: "60s", sex: "female", symptom: "leg", numb_side: "one", walk_rest: "yes", detail: [], onset: "1y", cause: "none" } },
  { name: "タクシー運転手・座ると片脚に響く", expect: "disc_hernia", a: { region: "low_back", age: "40s", sex: "male", symptom: "leg", numb_side: "one", walk_rest: "no", detail: ["sit", "cough"], onset: "3m", cause: "none" } },
  { name: "事務職・腰が重だるい（何年も）", expect: "chronic_lbp", a: { region: "low_back", age: "40s", sex: "female", symptom: "sit", detail: ["sit"], onset: "1y", cause: "none" } },
  { name: "60代女性・正座と階段がつらい", expect: "knee_oa", a: { region: "knee", age: "60s", sex: "female", symptom: "start", weight_bear: "pain", detail: ["start", "stairs", "swell"], onset: "1y", cause: "none" } },
  { name: "バスケ部・お皿の下が痛い", expect: "jumper", a: { region: "knee", age: "u20", sex: "female", symptom: "stairs", weight_bear: "ok", detail: ["below"], onset: "3m", cause: "sports" } },
  { name: "立ち仕事・朝の一歩目のかかと", expect: "plantar", a: { region: "ankle", age: "40s", sex: "male", symptom: "heel", weight_bear: "pain", detail: ["heel"], onset: "6m", cause: "none" } },
  { name: "育児中・手首の親指側", expect: "dequervain", a: { region: "hand", age: "20s", sex: "female", pregnant: "yes", symptom: "wrist", detail: ["thumb"], onset: "1m", cause: "none" } },
  { name: "大工・金づちで肘の外側", expect: "tennis", a: { region: "hand", age: "40s", sex: "male", symptom: "elbow", detail: ["grip", "elbowout"], onset: "3m", cause: "sports" } },
  { name: "パソコン作業・夕方に頭が締めつけられる", expect: "tension_ha", a: { region: "head", age: "20s", sex: "male", symptom: "band", desk: "gt5", head_freq: "weekly", detail: ["band", "neck"], onset: "6m" } },
];
