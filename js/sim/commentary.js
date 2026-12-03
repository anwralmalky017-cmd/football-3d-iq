// Arabic text lines for match events. Picks a line at random from a small set.
const LINES = {
  goal: ['هدف!! {scorer} يسجل لفريق {team}', 'يا سلام! {scorer} يدخل الكرة الشبكة', 'الكرة بالشباك! {scorer} يفرح الجماهير'],
  goalOwn: ['هدف بالخطأ من {scorer}!', 'ما كانت لازم تدخل هاي الكرة!'],
  penGoal: ['ضربة جزاء وتسجيل من {scorer}', '{scorer} ينفذها بهدوء ويسجل'],
  shot: ['تسديدة قوية من {scorer}', '{scorer} يسدد من خارج المنطقة', 'محاولة من {scorer}'],
  save: ['الحارس يبعد الكرة!', 'تصدي رائع من الحارس', 'الحارس يمسك الكرة'],
  post: ['الكرة تضرب القائم!', 'القائم ينقذ الموقف!'],
  miss: ['راحت بعيد عن المرمى', 'ضيعها {scorer}'],
  offside: ['تسلل واضح', 'الحكم يرفع الراية للتسلل'],
  foul: ['خطأ على {scorer}', 'الحكم يوقف اللعب بسبب خطأ'],
  yellow: ['إنذار للاعب {scorer}', 'بطاقة صفراء'],
  red: ['طرد! {scorer} يخرج من الملعب', 'بطاقة حمراء!'],
  corner: ['ركلة ركنية', 'ركنية لصالح {team}'],
  throw: ['رمية تماس لصالح {team}'],
  goalKick: ['ركلة مرمى'],
  freeKick: ['ركلة حرة مباشرة'],
  penalty: ['ضربة جزاء!', 'الحكم يشير إلى النقطة'],
  kickoff: ['انطلقت المباراة!', 'بداية الشوط الثاني'],
  halftime: ['انتهى الشوط الأول', 'استراحة بين الشوطين'],
  fulltime: ['انتهت المباراة'],
  sub: ['تبديل: دخل {scorer}'],
};

let seed = 1;
function pickLine(list) {
  seed = (seed * 16807) % 2147483647;
  return list[seed % list.length];
}

export function lineFor(type, ctx = {}) {
  const key = {
    shot: 'shot', save: 'save', post: 'post', miss: 'miss', offside: 'offside', foul: 'foul',
    card: ctx.card === 'red' ? 'red' : 'yellow', penalty: 'penalty', halftime: 'halftime', fulltime: 'fulltime',
    sub: 'sub', restart: ctx.kind === 'corner' ? 'corner' : ctx.kind === 'throw' ? 'throw'
      : ctx.kind === 'goalKick' ? 'goalKick' : ctx.kind === 'freeKick' ? 'freeKick' : ctx.kind === 'penalty' ? 'penalty' : null,
    kickoffHalf: 'kickoff',
  }[type];
  if (type === 'goal') return fill(ctx.ownGoal ? pickLine(LINES.goalOwn) : ctx.penalty ? pickLine(LINES.penGoal) : pickLine(LINES.goal), ctx);
  if (!key || !LINES[key]) return '';
  return fill(pickLine(LINES[key]), ctx);
}

function fill(text, ctx) {
  return text.replace('{scorer}', ctx.scorer || '').replace('{team}', ctx.team || '');
}
