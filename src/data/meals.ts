import type { MealTemplate, PlanItem, Slot } from '../domain/types'

const i = (s: string): PlanItem[] => s.split(' ').map((x) => { const [foodId, a] = x.split(':'); return { foodId, amount: Number(a) } })
type T = [name: string, items: string, method: string, swaps: string]
const OAT_M = '燕麦加牛奶，微波 2 分钟或小火煮 4 分钟；鸡蛋冷水下锅，水开后煮 8 分钟。水果切片放上面。'
const BREAD_M = '面包烤 2 分钟；鸡蛋水煮 8 分钟，或用不粘锅少油煎熟。牛奶直接喝或加热。'
const OAT_S = '牛奶可换无糖豆奶；燕麦可换全麦面包 80–100g；鸡蛋可换高蛋白酸奶 150g。'
const BREAD_S = '面包可换燕麦 60g（干重）或贝果 1 个；牛奶可换无糖豆奶。'

/** 七天循环食谱，键为星期（0=周日） */
const WEEK: Record<number, Record<Slot, T>> = {
  1: {
    breakfast: ['燕麦牛奶鸡蛋香蕉', 'oats:60 milk:250 egg:100 banana:110', OAT_M, OAT_S],
    lunch: ['鸡胸米饭西兰花', 'chicken-breast:150 rice:200 broccoli:200', '鸡胸切厚片，加盐和黑胡椒，中火每面煎 4–5 分钟到完全熟透；西兰花焯水 3 分钟。', '鸡胸可换火鸡胸、去皮鸡腿或虾仁；米饭可换土豆 250g。'],
    dinner: ['三文鱼土豆蔬菜', 'salmon:150 potato:250 mixed-veg:200', '烤箱 200°C：土豆切块先烤 20 分钟，放入三文鱼和蔬菜再烤 12–15 分钟。', '三文鱼可换鲭鱼或鳕鱼；土豆可换红薯或米饭。'],
    snack: ['高蛋白酸奶水果', 'skyr:200 fruit:150', '拌匀即可。', '可换牛奶 300ml 加水果，或茅屋奶酪 150g。'],
  },
  2: {
    breakfast: ['全麦面包鸡蛋牛奶', 'wholemeal-bread:100 egg:100 milk:250', BREAD_M, BREAD_S],
    lunch: ['瘦牛肉米饭青菜', 'beef-lean:150 rice:200 greens:200', '牛肉切薄片，大火快炒 2–3 分钟盛出；同一口锅炒青菜，最后拌回牛肉。', '牛肉可换瘦猪肉或鸡腿肉；米饭可换面条 200g。'],
    dinner: ['鸡胸番茄意面', 'chicken-breast:150 pasta:200 tomato:200', '意面按包装时间煮熟；番茄切块炒出汁，加入切块鸡胸煮到熟透，拌面。', '鸡胸可换虾仁或牛肉末；番茄可换罐装番茄。'],
    snack: ['酸奶坚果', 'greek-yogurt:200 nuts:20', '拌匀即可。', '坚果过敏时换水果 150g。'],
  },
  3: {
    breakfast: ['燕麦牛奶鸡蛋苹果', 'oats:60 milk:250 egg:100 apple:150', OAT_M, OAT_S],
    lunch: ['金枪鱼土豆蔬菜', 'tuna:120 potato:250 mixed-veg:200', '土豆煮 15 分钟或微波 8 分钟；金枪鱼沥干，和蔬菜一起拌，加柠檬汁和黑胡椒。', '金枪鱼可换鸡胸或鹰嘴豆加鸡蛋；土豆可换全麦面包。'],
    dinner: ['豆腐鸡蛋米饭青菜', 'tofu:200 egg:100 rice:200 greens:200', '豆腐切块煎到微黄，倒入打散的鸡蛋炒熟；青菜另炒或焯水。', '大豆过敏时换鸡胸 120g；鸡蛋可换虾仁。'],
    snack: ['高蛋白酸奶', 'skyr:200', '直接吃。', '可换牛奶 300ml 或乳清蛋白 1 勺。'],
  },
  4: {
    breakfast: ['燕麦牛奶鸡蛋香蕉', 'oats:60 milk:250 egg:100 banana:110', OAT_M, OAT_S],
    lunch: ['鸡胸米饭蔬菜', 'chicken-breast:150 rice:200 mixed-veg:200', '鸡胸煎或烤到完全熟透；蔬菜蒸或微波 4 分钟。', '鸡胸可换火鸡胸；米饭可换糙米饭。'],
    dinner: ['瘦牛肉土豆蔬菜', 'beef-lean:150 potato:250 mixed-veg:200', '土豆切块烤或煮熟；牛肉煎到喜欢的熟度，静置 3 分钟再切。', '牛肉可换瘦猪肉；土豆可换红薯。'],
    snack: ['酸奶水果', 'greek-yogurt:200 fruit:150', '拌匀即可。', '可换高蛋白酸奶。'],
  },
  5: {
    breakfast: ['全麦面包鸡蛋牛奶', 'wholemeal-bread:100 egg:100 milk:250', BREAD_M, BREAD_S],
    lunch: ['三文鱼米饭蔬菜', 'salmon:150 rice:200 mixed-veg:200', '三文鱼皮朝下中火煎 5 分钟，翻面 3 分钟；蔬菜蒸熟。', '三文鱼可换鳕鱼或虾仁；米饭可换土豆。'],
    dinner: ['鸡胸意面蔬菜', 'chicken-breast:150 pasta:200 mixed-veg:200', '意面煮熟；鸡胸和蔬菜切块炒熟，加入意面和少量煮面水拌匀。', '意面可换米饭；鸡胸可换火鸡胸。'],
    snack: ['酸奶坚果', 'greek-yogurt:200 nuts:20', '拌匀即可。', '坚果过敏时换水果 150g。'],
  },
  6: {
    breakfast: ['燕麦牛奶鸡蛋水果', 'oats:60 milk:250 egg:100 fruit:150', OAT_M, OAT_S],
    lunch: ['瘦牛肉米饭蔬菜', 'beef-lean:150 rice:200 mixed-veg:200', '牛肉切片快炒 2–3 分钟；蔬菜炒熟或蒸熟。', '牛肉可换鸡腿肉或瘦猪肉。'],
    dinner: ['鳕鱼土豆蔬菜', 'cod:180 potato:250 mixed-veg:200', '烤箱 200°C：土豆切块先烤 20 分钟，放入鳕鱼再烤 12 分钟。', '鳕鱼可换三文鱼或鸡胸。'],
    snack: ['高蛋白酸奶', 'skyr:200', '直接吃。', '可换牛奶 300ml。'],
  },
  0: {
    breakfast: ['全麦面包鸡蛋牛奶', 'wholemeal-bread:100 egg:100 milk:250', BREAD_M, BREAD_S],
    lunch: ['鸡胸米饭蔬菜', 'chicken-breast:150 rice:200 mixed-veg:200', '鸡胸煎或烤到完全熟透；蔬菜蒸或微波 4 分钟。', '鸡胸可换火鸡胸或虾仁。'],
    dinner: ['豆腐鸡蛋米饭蔬菜', 'tofu:200 egg:100 rice:200 mixed-veg:200', '豆腐切块煎到微黄，倒入打散的鸡蛋炒熟；蔬菜另炒。', '大豆过敏时换鸡胸 120g。'],
    snack: ['高蛋白酸奶水果', 'skyr:200 fruit:150', '拌匀即可。', '可换牛奶 300ml 加水果。'],
  },
}
export const SLOTS: Slot[] = ['breakfast', 'lunch', 'dinner', 'snack']
export const SLOT_NAME: Record<Slot, string> = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', snack: '加餐' }

export function mealTemplate(wd: number, slot: Slot): MealTemplate {
  const [name, items, method, swaps] = WEEK[wd][slot]
  return { id: `tpl-${wd}-${slot}`, name, slot, items: i(items), method, swaps }
}
export const ALL_TEMPLATES: MealTemplate[] = [1, 2, 3, 4, 5, 6, 0].flatMap((wd) => SLOTS.map((s) => mealTemplate(wd, s)))
