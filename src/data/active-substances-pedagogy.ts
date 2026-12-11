/**
 * Fiches Pédagogiques des Matières Actives — Doula Agro (100 % Hors Ligne, FR/AR)
 * Distinction rigoureuse :
 *   - Action sur la plante : Contact | Systémique | Translaminaire
 *   - Mode d'action sur la cible : Multisite | Unisite | Biologique | Physique
 * Aucune formulation scientifiquement inexacte (jamais « immunité anti-résistance »).
 */

export type PlantActionType = "contact" | "systemique" | "translaminaire";
export type TargetActionType = "multisite" | "unisite" | "biologique" | "physique";
export type ResistanceRiskLevel = "faible" | "modere" | "eleve";

export interface ActiveSubstancePedagogy {
  key: string;
  aliases: string[];
  nameFr: string;
  nameAr: string;
  fracIrac: string;
  chemicalFamilyFr: string;
  chemicalFamilyAr: string;
  plantAction: PlantActionType;
  targetAction: TargetActionType;
  positioningFr: string;
  positioningAr: string;
  howItWorksFr: string;
  howItWorksAr: string;
  plantActionDetailFr: string;
  plantActionDetailAr: string;
  targetActionDetailFr: string;
  targetActionDetailAr: string;
  prosFr: string;
  prosAr: string;
  limitsFr: string;
  limitsAr: string;
  rainBehaviorFr: string;
  rainBehaviorAr: string;
  rainfastHours: number | null;
  resistanceRisk: ResistanceRiskLevel;
  resistanceDetailFr: string;
  resistanceDetailAr: string;
  typicalDarDays: number;
  typicalDreHours: number;
}

export const ACTIVE_SUBSTANCES_PEDAGOGY: ActiveSubstancePedagogy[] = [
  {
    key: "captane",
    aliases: ["captane", "captan", "criptan", "phytocap"],
    nameFr: "Captane",
    nameAr: "كابتان",
    fracIrac: "FRAC M04",
    chemicalFamilyFr: "Phtalimides",
    chemicalFamilyAr: "الفثاليميدات (Phtalimides)",
    plantAction: "contact",
    targetAction: "multisite",
    positioningFr: "Préventif (avant germination des spores)",
    positioningAr: "وقائي (قبل إنبات الأبواغ)",
    howItWorksFr: "Forme un film protecteur à la surface des feuilles et fruits qui empêche la germination des spores fongiques.",
    howItWorksAr: "يكوّن طبقة واقية على سطح الأوراق والثمار تمنع إنبات أبواغ الفطريات.",
    plantActionDetailFr: "Contact : reste en surface de la plante sans pénétrer dans les tissus ni migrer dans la sève.",
    plantActionDetailAr: "بالملامسة: يبقى على سطح النبات ولا يخترق الأنسجة ولا ينتقل في العصارة.",
    targetActionDetailFr: "Multisite : bloque simultanément plusieurs réactions enzymatiques vitales du champignon.",
    targetActionDetailAr: "متعدد المواقع: يوقف عدة تفاعلات إنزيمية حيوية للفطر في آن واحد.",
    prosFr: "Très utile en base préventive et en rotation pour limiter la pression de sélection sur les fongicides unisites.",
    prosAr: "مفيد جداً كقاعدة وقائية وفي التناوب لتقليل ضغط الانتخاب على المبيدات أحادية الموقع.",
    limitsFr: "Aucun effet curatif une fois le champignon installé ; lessivé par les fortes pluies ; incompatible avec les huiles.",
    limitsAr: "لا يملك مفعولاً علاجياً بعد حدوث الإصابة؛ يُغسل بالأمطار الغزيرة؛ غير متوافق مع الزيوت.",
    rainBehaviorFr: "Sensible au lessivage : une pluie supérieure à 20 mm réduit fortement la protection de surface.",
    rainBehaviorAr: "حساس للغسيل: الأمطار التي تفوق 20 ملم تقلل بشكل كبير الحماية السطحية.",
    rainfastHours: 4,
    resistanceRisk: "faible",
    resistanceDetailFr: "Risque faible grâce à son action multisite (sans jamais constituer une garantie absolue).",
    resistanceDetailAr: "خطر منخفض بفضل تأثيره متعدد المواقع (دون أن يعني ذلك انعدام الخطر مطلقاً).",
    typicalDarDays: 21,
    typicalDreHours: 48,
  },
  {
    key: "cuivre",
    aliases: ["cuivre", "oxychlorure", "bouillie", "nucop", "curenox", "champ flo"],
    nameFr: "Oxychlorure / Sulfate de cuivre",
    nameAr: "أوكسيكلورور / كبريتات النحاس",
    fracIrac: "FRAC M01",
    chemicalFamilyFr: "Composés minéraux cupriques",
    chemicalFamilyAr: "المركبات النحاسية المعدنية",
    plantAction: "contact",
    targetAction: "multisite",
    positioningFr: "Préventif (fongicide et bactéricide de surface)",
    positioningAr: "وقائي (مبيد فطري وبكتيري سطحي)",
    howItWorksFr: "Les ions Cu²⁺ libérés en surface dénaturent les protéines et membranes des spores et bactéries.",
    howItWorksAr: "أيونات النحاس المتحررة على السطح تعطل بروتينات وأغشية الأبواغ والبكتيريا.",
    plantActionDetailFr: "Contact : agit strictement en surface ; ne protège pas les nouvelles pousses apparues après application.",
    plantActionDetailAr: "بالملامسة: يعمل على السطح فقط ولا يحمي النموات الجديدة التي تظهر بعد الرش.",
    targetActionDetailFr: "Multisite : agit sur de multiples cibles cellulaires des champignons et bactéries.",
    targetActionDetailAr: "متعدد المواقع: يستهدف عدة مواقع خلوية في الفطريات والبكتيريا.",
    prosFr: "Large spectre (œil de paon, tavelure, chancres, bactérioses) et risque de résistance très faible.",
    prosAr: "واسع الطيف (عين الطاووس، الجرب، التقرحات، البكتيريا) وخطر مقاومة منخفض جداً.",
    limitsFr: "Phytotoxique sur floraison et jeunes fruits (roussissure sur pommier) ; lessivable par fortes pluies.",
    limitsAr: "قد يسبب سمية نباتية أثناء الإزهار وعلى الثمار الفتية (تصدأ التفاح)؛ قابل للغسيل بالمطر.",
    rainBehaviorFr: "Bonne tenue aux petites pluies, mais renouvellement nécessaire après cumul > 20–25 mm.",
    rainBehaviorAr: "ثبات جيد مع الأمطار الخفيفة، لكنه يتطلب التجديد بعد تراكم > 20–25 ملم.",
    rainfastHours: 3,
    resistanceRisk: "faible",
    resistanceDetailFr: "Risque faible sur champignons (multisite) ; des souches bactériennes tolérantes existent localement.",
    resistanceDetailAr: "خطر منخفض لدى الفطريات (متعدد المواقع) مع إمكانية ظهور سلالات بكتيرية متحملة.",
    typicalDarDays: 21,
    typicalDreHours: 24,
  },
  {
    key: "soufre",
    aliases: ["soufre", "thiovit", "kumulus", "microthiol"],
    nameFr: "Soufre micronisé",
    nameAr: "كبريت ميكروني",
    fracIrac: "FRAC M02",
    chemicalFamilyFr: "Soufre inorganique",
    chemicalFamilyAr: "الكبريت غير العضوي",
    plantAction: "contact",
    targetAction: "multisite",
    positioningFr: "Préventif (et freinateur sur oïdium et acariens)",
    positioningAr: "وقائي (وكابح للبياض الدقيقي والعناكب)",
    howItWorksFr: "Agit par contact direct et par vapeurs contre les spores d'oïdium.",
    howItWorksAr: "يعمل بالملامسة المباشرة وعبر الأبخرة ضد أبواغ البياض الدقيقي.",
    plantActionDetailFr: "Contact : reste sur la surface foliaire.",
    plantActionDetailAr: "بالملامسة: يبقى على سطح الأوراق.",
    targetActionDetailFr: "Multisite : perturbe la respiration cellulaire du champignon.",
    targetActionDetailAr: "متعدد المواقع: يعطل التنفس الخلوي للفطر.",
    prosFr: "Référence préventive contre l'oïdium, compatible avec une stratégie anti-résistance.",
    prosAr: "مرجع وقائي ضد البياض الدقيقي ومتوافق مع استراتيجية منع المقاومة.",
    limitsFr: "Risque de brûlures foliaires si température > 28–30 °C ; délai obligatoire avant/après huile minérale.",
    limitsAr: "خطر حروق للأوراق إذا تجاوزت الحرارة 28–30°م؛ يجب احترام فاصل زمني مع الزيوت المعدنية.",
    rainBehaviorFr: "Lessivé par les pluies importantes.",
    rainBehaviorAr: "يُغسل بالأمطار الغزيرة.",
    rainfastHours: 4,
    resistanceRisk: "faible",
    resistanceDetailFr: "Risque faible grâce au mode d'action multisite.",
    resistanceDetailAr: "خطر منخفض بفضل التأثير متعدد المواقع.",
    typicalDarDays: 7,
    typicalDreHours: 24,
  },
  {
    key: "difenoconazole",
    aliases: ["difenoconazole", "difénoconazole", "score", "agrim 25", "azostar"],
    nameFr: "Difénoconazole",
    nameAr: "ديفينوكونازول",
    fracIrac: "FRAC 3",
    chemicalFamilyFr: "Triazoles (IBS / DMI)",
    chemicalFamilyAr: "التريازولات (Triazoles - DMI)",
    plantAction: "systemique",
    targetAction: "unisite",
    positioningFr: "Préventif et curatif précoce (post-infection rapide)",
    positioningAr: "وقائي وعلاجي مبكر (بعد بداية العدوى)",
    howItWorksFr: "Pénètre dans la feuille et bloque la synthèse de l'ergostérol, indispensable à la membrane du champignon.",
    howItWorksAr: "يخترق الورقة ويوقف تصنيع الإرغوستيرول الضروري لغشاء الفطر.",
    plantActionDetailFr: "Systémique local / pénétrant : entre dans les tissus foliaires (bonne tenue après séchage).",
    plantActionDetailAr: "جهازي موضعي / نافذ: يدخل أنسجة الورقة ويثبت جيداً بعد الجفاف.",
    targetActionDetailFr: "Unisite : cible une enzyme précise (C14-déméthylase).",
    targetActionDetailAr: "أحادي الموقع: يستهدف إنزيماً محدداً في الفطر.",
    prosFr: "Efficace sur tavelure et oïdium ; moins lessivable une fois absorbé (2 h sans pluie).",
    prosAr: "فعال ضد الجرب والبياض الدقيقي؛ أقل عرضة للغسيل بعد امتصاصه (ساعتان دون مطر).",
    limitsFr: "Ne résout pas une pluie immédiate avant séchage ; risque de résistance si répété sans alternance.",
    limitsAr: "لا يحمي إذا سقط المطر مباشرة قبل الجفاف؛ خطر نشوء مقاومة عند التكرار دون تناوب.",
    rainBehaviorFr: "Bonne résistance au lessivage après 2 heures de séchage sans pluie.",
    rainBehaviorAr: "مقاومة جيدة للغسيل بعد ساعتين من الجفاف دون مطر.",
    rainfastHours: 2,
    resistanceRisk: "modere",
    resistanceDetailFr: "Risque modéré : limiter le nombre d'applications/saison et alterner avec d'autres groupes FRAC.",
    resistanceDetailAr: "خطر متوسط: يجب تقليل عدد التطبيقات في الموسم والتناوب مع مجموعات FRAC أخرى.",
    typicalDarDays: 14,
    typicalDreHours: 24,
  },
  {
    key: "abamectine",
    aliases: ["abamectine", "abamectin", "zorro", "zoro", "vertimec", "verlan", "vapcomic", "bactimec"],
    nameFr: "Abamectine",
    nameAr: "أبامكتين",
    fracIrac: "IRAC 6",
    chemicalFamilyFr: "Avermectines",
    chemicalFamilyAr: "الأفيرمكتينات (Avermectines)",
    plantAction: "translaminaire",
    targetAction: "unisite",
    positioningFr: "Curatif sur acariens, psylles et mineuses dès les premiers foyers",
    positioningAr: "علاجي ضد العناكب وصانعات الأنفاق عند بداية البؤر",
    howItWorksFr: "Agit par ingestion et contact en paralysant le système nerveux des acariens et insectes cibles.",
    howItWorksAr: "يعمل بالابتلاع والملامسة عبر شل الجهاز العصبي للعناكب والحشرات المستهدفة.",
    plantActionDetailFr: "Translaminaire : traverse l'épaisseur de la feuille pour atteindre les ravageurs sur la face inférieure.",
    plantActionDetailAr: "عابر للورقة (Translaminaire): يخترق سمك الورقة للوصول إلى الآفات في الوجه السفلي.",
    targetActionDetailFr: "Unisite : activateur allostérique des canaux chlorure du glutamate.",
    targetActionDetailAr: "أحادي الموقع: ينشط قنوات الكلوريد المرتبطة بالغلوتامات.",
    prosFr: "Très efficace sur la face inférieure des feuilles ; faible persistance en surface (moins toxique après séchage).",
    prosAr: "فعال جداً ضد الآفات في الوجه السفلي للأوراق.",
    limitsFr: "Dégradé rapidement par les UV (appliquer le soir) ; toxique pour les abeilles hors période de repos.",
    limitsAr: "يتفكك بسرعة بأشعة الشمس (يفضل الرش مساءً)؛ سام للنحل.",
    rainBehaviorFr: "Relativement abrité une fois pénétré dans le parenchyme (2–4 h sans pluie).",
    rainBehaviorAr: "محمي نسبياً بعد اختراقه للورقة (2–4 ساعات دون مطر).",
    rainfastHours: 3,
    resistanceRisk: "modere",
    resistanceDetailFr: "Risque modéré à élevé sur acariens en cas d'applications répétées : alterner impérativement le groupe IRAC.",
    resistanceDetailAr: "خطر متوسط إلى مرتفع لدى العناكب عند التكرار: يجب التناوب مع مجموعة IRAC أخرى.",
    typicalDarDays: 14,
    typicalDreHours: 24,
  },
  {
    key: "deltamethrine",
    aliases: ["deltamethrine", "deltaméthrine", "decis", "dicis", "deltacal", "deltarin"],
    nameFr: "Deltaméthrine",
    nameAr: "دلتامثرين",
    fracIrac: "IRAC 3A",
    chemicalFamilyFr: "Pyréthrinoïdes de synthèse",
    chemicalFamilyAr: "البيريثرويدات المصنّعة",
    plantAction: "contact",
    targetAction: "unisite",
    positioningFr: "Choc insecticide sur adultes et jeunes larves exposés",
    positioningAr: "مبيد حشري صاعق ضد الحشرات البالغة واليرقات المكشوفة",
    howItWorksFr: "Perturbe les canaux sodium nerveux de l'insecte, provoquant une paralysie rapide (effet choc).",
    howItWorksAr: "يعطل قنوات الصوديوم العصبية للحشرة مسبباً شللاً سريعاً.",
    plantActionDetailFr: "Contact : agit en surface par contact direct et ingestion.",
    plantActionDetailAr: "بالملامسة: يعمل على السطح بالملامسة والابتلاع.",
    targetActionDetailFr: "Unisite : modulateur des canaux sodium.",
    targetActionDetailAr: "أحادي الموقع: يؤثر على قنوات الصوديوم العصبية.",
    prosFr: "Action choc rapide à faible dose.",
    prosAr: "تأثير صاعق سريع بجرعة منخفضة.",
    limitsFr: "Non sélectif (impact fort sur auxiliaires/abeilles, risque de pullulation d'acariens) ; DAR strict sur olivier.",
    limitsAr: "غير انتقائي (يؤثر على الحشرات النافعة والنحل وقد يسبب تكاثر العناكب)؛ DAR صارم على الزيتون.",
    rainBehaviorFr: "Lipophile : bonne adhérence sur cuticule après séchage (2 h), mais efficacité réduite par pluie immédiate.",
    rainBehaviorAr: "يلتصق جيداً بالطبقة الشمعية بعد الجفاف (ساعتان)، لكن المطر المباشر يضعفه.",
    rainfastHours: 2,
    resistanceRisk: "eleve",
    resistanceDetailFr: "Risque élevé de résistance (mutations kdr) : limiter strictement les usages et alterner.",
    resistanceDetailAr: "خطر مقاومة مرتفع: يجب تقييد عدد الاستعمالات والتناوب الصارم.",
    typicalDarDays: 14,
    typicalDreHours: 24,
  },
];

export function findActiveSubstancePedagogy(rawName?: string | null): ActiveSubstancePedagogy | null {
  if (!rawName) return null;
  const norm = rawName
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  if (!norm) return null;
  for (const item of ACTIVE_SUBSTANCES_PEDAGOGY) {
    if (item.aliases.some((a) => norm.includes(a.normalize("NFD").replace(/[\u0300-\u036f]/g, "")))) {
      return item;
    }
  }
  return null;
}
