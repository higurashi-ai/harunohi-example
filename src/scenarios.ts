import { scenarioCatalog } from './scenario-catalog';

export type CharacterMotion = 'approach' | 'nod' | 'tilt' | 'glance' | 'laugh' | 'surprise';
export type CharacterExpression = 'neutral' | 'smile' | 'angry' | 'sad' | 'surprised';
export type Framing = 'wide' | 'medium' | 'close';
export type ScenarioMusic = 'station' | 'cafe' | 'shore';
export type Ambience = 'birds' | 'rain' | 'window-rain' | 'lane' | 'waves';
export type SceneEffect =
  | 'train' | 'crossing' | 'footsteps' | 'footsteps-wet' | 'footsteps-together'
  | 'paper' | 'doorbell' | 'cup' | 'buoy' | 'record';

export type Backdrop = {
  image: string;
  ambience?: Ambience;
};

export type Line = {
  speaker?: 'ハル' | 'あなた';
  text: string;
  effect?: SceneEffect;
};

type ScriptLine = Line & {
  motion?: CharacterMotion;
  expression?: CharacterExpression;
  framing?: Framing;
  character?: boolean;
  legacyStep?: number;
  ambience?: Ambience | null;
};

export type StoryBeat = Omit<ScriptLine, 'character' | 'expression' | 'framing' | 'ambience'> & {
  backdrop: Backdrop;
  character: boolean;
  expression: CharacterExpression;
  framing: Framing;
  ambience?: Ambience;
  autoMs: number;
};

export type Scenario = {
  id: string;
  number: string;
  title: string;
  preview: string;
  music: ScenarioMusic;
  lines: readonly StoryBeat[];
  conversation: Backdrop;
  invitation: string;
  opening: string;
  situation: string;
  closing: Line;
};

type Scene = { backdrop: Backdrop; lines: readonly ScriptLine[] };

const READING_MS = 5 * 60 * 1_000;

function buildStory(...scenes: Scene[]): StoryBeat[] {
  const beats = scenes.flatMap(({ backdrop, lines }) => {
    let character = false;
    let expression: CharacterExpression = 'neutral';
    let framing: Framing = 'wide';
    let ambience = backdrop.ambience;
    return lines.map((line) => {
      character = line.character ?? (character || line.speaker === 'ハル');
      if (line.expression !== undefined || line.speaker === 'ハル') expression = line.expression ?? 'neutral';
      framing = line.framing ?? framing;
      if (line.ambience !== undefined) ambience = line.ambience ?? undefined;
      return { ...line, backdrop, character, expression, framing, ambience };
    });
  });
  const weight = (line: Line) => Array.from(line.text).length + 16;
  const total = beats.reduce((sum, line) => sum + weight(line), 0);
  return beats.map((line) => ({ ...line, autoMs: Math.round(READING_MS * weight(line) / total) }));
}

const waitingRoom = { image: scenarioCatalog.station.image };
const platform = { image: '/media/station.webp', ambience: 'birds' } satisfies Backdrop;
const cafeStreet = { image: scenarioCatalog.cafe.image };
const cafe = { image: '/media/cafe.webp' };
const shoreLane = { image: scenarioCatalog.shore.image, ambience: 'lane' } satisfies Backdrop;
const shore = { image: '/media/shore.webp', ambience: 'waves' } satisfies Backdrop;

export const scenarios: readonly Scenario[] = [
  {
    ...scenarioCatalog.station,
    music: 'station',
    lines: buildStory(
      {
        backdrop: waitingRoom,
        lines: [
          { text: '春野駅の待合室に入ったところで、外からドアの閉まる音が聞こえた。旧い床板の上で足を止める。走っても、もう間に合わない。', effect: 'train' },
          { text: '窓越しに、最後の車両がゆっくり遠ざかるのを見送った。買ったばかりの切符だけが、手のひらの中で少し温かい。' },
          { text: 'ベンチの背に、一枚だけ新しい板がはめられている。前に来たときは、端に大きなささくれがあって、いつもそこを避けて座った。' },
          { text: '窓の下の掲示板には、開きっぱなしの扉を閉めないでほしいと書いてあった。床の花びらを外へ掃き出すためだそうだ。' },
          { text: 'しゃがんで一枚拾った。裏返すと、濃い桃色は端のほうにしか残っていない。表に返して、切符と一緒に掌に載せた。' },
          { text: '外から風が入り、掲示板の紙が一斉に持ち上がった。鞄を持ち直し、開いた扉からホームへ出る。', effect: 'paper' },
        ],
      },
      {
        backdrop: platform,
        lines: [
          { text: '四月の午後。一本乗り遅れた電車の代わりに、春風がホームへ滑り込んだ。山のほうから鳥の声がして、そのあとで線路が静かになった。', legacyStep: 0 },
          { text: 'ベンチの端に鞄を置いて、時刻表を見上げる。次の電車まで、あと十二分。急いで帰る用事もないのに、無駄にした気がした。', legacyStep: 1 },
          { text: 'もう座ろうとしたとき、改札の向こうから軽い足音がした。呼ばれるより先に、振り返る。', effect: 'footsteps' },
          { speaker: 'ハル', text: 'あ、やっぱりいた。改札の外から、きみの鞄が見えたんだ。いつもそれ、ベンチの端に置くよね。', motion: 'approach', framing: 'medium', legacyStep: 2 },
          { speaker: 'あなた', text: 'ハルも電車、乗り遅れたの？', legacyStep: 3 },
          { speaker: 'ハル', text: 'ううん。今日は歩いて帰るつもり。駅の桜、そろそろ散っちゃいそうだから見に来たの。遠くからでも、ここの木だけまだ白く見えたから。', motion: 'glance', legacyStep: 4 },
          { text: 'ハルは時刻表を確かめてから、ベンチの空いたほうを指した。私が鞄を膝に移すと、隣で小さく息をついた。' },
          { speaker: 'ハル', text: 'さっき待合室、見た？　ベンチの板が一枚だけ新しくなってる。毎朝お掃除してる人が、やっと直せたって言ってたよ。', motion: 'nod' },
          { speaker: 'あなた', text: 'ちょうど気づいたところ。座った跡がつくまで、あの板だけ目立ちそうだね。' },
          { speaker: 'ハル', text: 'たぶん、すぐ同じ色になるよ。ここで電車を待つ人、思ったよりいるから。朝はみんな立ってて、座るところを見ないけど。', motion: 'tilt' },
          { text: '絶えず何かに急いでいた朝のことを思い出した。車窓からこの駅の桜を見ても、次の日にはどんな色だったか忘れていた。' },
          { speaker: 'ハル', text: '去年の春、ここで一緒に帰ってた子が引っ越したんだ。最後の日、電車が遅れて。十五分もあるのに、ふたりとも時刻表ばかり見てた。', expression: 'sad', motion: 'glance', framing: 'close' },
          { speaker: 'あなた', text: '何か話すつもりだった？' },
          { speaker: 'ハル', text: 'うん。手紙も持ってた。でも本人を前にしたら、どこから話せばいいか分からなくて。駅を出るときにやっと渡した。', motion: 'tilt' },
          { text: 'ハルは指で小さな長方形を作った。手紙と呼ぶにはずいぶん小さくて、折り畳んだ切符くらいの大きさだった。' },
          { speaker: 'ハル', text: '家で封筒を探してたらなくてね。前にここで余った切符の包み紙を折ったの。結局、書けたのは「元気でね」しかなかった。', expression: 'smile', motion: 'laugh' },
          { speaker: 'あなた', text: 'それ、喜んだと思う。' },
          { speaker: 'ハル', text: 'そうだったみたい。あとで向こうから写真が来た。机の上に、ぼろぼろの包み紙がまだ置いてあって。捨てていいのにって思ったら、なんか安心した。', motion: 'nod' },
          { text: '開いた手のひらから、さっき拾った花びらが飛んだ。伸ばした指のすぐ先を通って、線路の向こうへ見えなくなった。', framing: 'medium' },
          { speaker: 'ハル', text: 'あっ、せっかく拾ったのに。……大丈夫、ほら。まだこっち側にたくさん落ちてる。もう一枚、好きなの選んで。', expression: 'surprised', motion: 'surprise' },
          { text: '足元を見ると、影の中に小さな花びらが何枚もあった。いちばん薄い一枚を拾い、今度は切符に挟んだ。', effect: 'paper' },
          { speaker: 'あなた', text: '十二分もあるって思ってたのに、もう半分くらい経ったね。' },
          { speaker: 'ハル', text: 'うん。乗り遅れたって聞いたとき、きっと機嫌悪いと思った。でも、外の風に当たったら少しは楽になった？', motion: 'tilt' },
          { speaker: 'あなた', text: 'うん。いつもの電車に乗ってたら、ベンチも花びらも見ないまま帰ってた。' },
          { text: 'ハルの肩に、小さな花びらがひとつ落ちた。そう言おうとしたら、彼女が先に口を開いた。', legacyStep: 5 },
          { speaker: 'ハル', text: 'ねえ。きみは今日、ここに来るまでに何か春っぽいもの、見つけた？　花の名前とか、分からなくてもいいよ。', motion: 'tilt', framing: 'close', legacyStep: 6 },
          { text: '電車はまだ見えない。話そうと思えば、もう少しだけ時間があった。ハルは時刻表から目を離し、こちらを見た。', motion: 'nod' },
        ],
      },
    ),
    conversation: platform,
    invitation: '電車が来るまで、話さない？',
    opening: '次の電車が来るまで、きみの今日の話を聞かせてくれる？',
    situation: '四月の春野駅のホームで、友達と次の電車を待っています。友達は桜の花びらを切符に挟んでいます。さっき、待合室の新しいベンチの板と、引っ越した友達に切符の包み紙で作った手紙を渡した話をしました。',
    closing: { text: '向こうの踏切が鳴った。電車に乗ってから、切符のほかに、コートのポケットにも花びらが一枚入っていたことに気づいた。', effect: 'crossing' },
  },
  {
    ...scenarioCatalog.cafe,
    music: 'cafe',
    lines: buildStory(
      {
        backdrop: cafeStreet,
        lines: [
          { text: '商店通りの角を曲がると、目当ての本屋に明かりがついていなかった。戸の前の木の台も、いつもの張り紙ごと中にしまわれている。' },
          { text: '鞄から、引き換え票を出した。昨日もらった紙には受け取りの日付が書いてある。もう一度読んでも、今日は間違いなくその日だった。', effect: 'paper' },
          { text: 'スマホを取り出したところで、画面に水滴がひとつ落ちた。続けてふたつ。遠くの屋根に当たる音が急に大きくなる。', ambience: 'rain' },
          { speaker: 'ハル', text: 'そっち、軒が短いよ。こっちにおいで。……あぶなかった。いまの一粒、首の後ろに入った。', expression: 'surprised', motion: 'surprise', framing: 'medium' },
          { text: 'ハルに手招きされて、向かいの店の軒に入った。窓ガラスの向こうに琥珀色の明かりが見える。戸の横には、空っぽの傘立て。', effect: 'footsteps-wet' },
          { speaker: 'ハル', text: '本屋さん、今日は閉めるのが早かったみたい。私も探してた文庫があったんだけど、また明日かな。', motion: 'glance' },
          { speaker: 'あなた', text: 'せっかくここまで来たのに、ふたりとも空振りか。' },
          { speaker: 'ハル', text: '私、傘も持ってないから、いま帰るのも空振りだよ。ここの紅茶、おいしいんだ。雨がやむまで入っていく？', expression: 'smile', motion: 'laugh' },
          { text: '店先の小さな植木鉢に、水がたまっていく。通りの向こうまで走るか迷っている間に、ハルが扉を開けた。', motion: 'approach' },
        ],
      },
      {
        backdrop: cafe,
        lines: [
          { text: '扉の上の鈴が鳴った。店のいちばん奥だけが空いていたので、ふたりで窓辺に移る。曇ったガラスを、袖口で少し拭いた。', ambience: 'window-rain', effect: 'doorbell' },
          { text: '運ばれた紅茶は湯気が出ていて、まだ口をつけられない。しまいかけた引き換え票を、うっかり受け皿の下に敷いたままにした。', effect: 'cup' },
          { speaker: 'ハル', text: 'あ、その紙。端が濡れてるよ。……本の引き換えなんだね。そんなに待ってた本？', expression: 'surprised', motion: 'surprise', framing: 'medium' },
          { speaker: 'あなた', text: 'うん。前に途中まで借りて読んだ。最後だけずっと気になってて、買い直して最初から読もうと思って。' },
          { speaker: 'ハル', text: 'だったら、せっかくだから最初のことも教えて。最後が分からないなら、聞いても楽しみは減らないでしょ。', motion: 'tilt' },
          { text: '主人公が遠くの町で一通のはがきを拾うところから話した。人の名前は半分忘れていて、そのたびにハルが分かるまで待ってくれた。' },
          { text: '雨の音が小さくなって、ようやく窓の向こうの道が見えてきた。向かいの閉まった店に、さっきまで気づかなかった小さな飾りが見える。', legacyStep: 0 },
          { text: '喫茶店の窓辺で、さっき頼んだ紅茶をひと口飲んだ。熱さがちょうどよくなっていた。皿の下の引き換え票も、いつの間にか乾いている。', legacyStep: 1 },
          { speaker: 'ハル', text: '止んだね。……もう少し降っててもよかったのに。話の続きがいちばん気になるところだった。', motion: 'glance', legacyStep: 2, ambience: null },
          { speaker: 'あなた', text: '雨の日、好きだったっけ？', legacyStep: 3 },
          { speaker: 'ハル', text: '傘を忘れた日は嫌い。でも、こうやってお茶を飲む理由ができる日は、好きかも。帰ってから飲むのとは、何か違う気がする。', expression: 'angry', motion: 'tilt', legacyStep: 4 },
          { text: 'カップの縁に、小さな青い花が描かれていた。ふたりの皿は似ているけれど、ハルのほうの花には葉が一枚多い。', framing: 'close' },
          { speaker: 'ハル', text: '前もここで雨宿りしたの。予定が全部なくなって、何していいか分からなかった日。お店の人が、店じゅうのカップを机に並べて拭いてて。', expression: 'sad', motion: 'tilt' },
          { speaker: 'あなた', text: 'それを見てたの？' },
          { speaker: 'ハル', text: 'うん。花の色が一個ずつ違うねって言ったら、好きなカップを選んでいいって。ずいぶん悩んで、結局ちょうど手元にあったのにした。', expression: 'smile', motion: 'laugh' },
          { text: 'ハルのカップには、欠けたところを透明なもので直した跡があった。指先でそっとたどってから、彼女がカップをこちらに回す。' },
          { speaker: 'ハル', text: 'これ。あの日のと同じだと思う。今日も選んだわけじゃないのに出てきたから、うれしくて。', motion: 'nod' },
          { speaker: 'あなた', text: '予定表には書けないけど、今日来てよかったね。' },
          { speaker: 'ハル', text: 'うん。予定が空いた瞬間だけは、何か失敗したみたいな気持ちになるけどね。あとから考えたら、覚えてるのはこういう日のほうが多い。', motion: 'nod', framing: 'medium' },
          { text: 'ハルはカップを両手で持ち、窓ガラスを伝う最後のしずくを目で追った。通りに落ちて、それとほとんど同時に水たまりが光った。', legacyStep: 5 },
          { speaker: 'ハル', text: 'きみだったら、予定がひとつなくなった日に何する？　何もしないで帰るのも、けっこういいと思う。', motion: 'tilt', framing: 'close', legacyStep: 6 },
          { text: '店の奥で、また別のカップを拭く音がした。ハルはカップの取っ手に指をかけたまま、ゆっくりとこちらを向いた。', motion: 'glance', effect: 'cup' },
        ],
      },
    ),
    conversation: cafe,
    invitation: '紅茶が冷めるまで、ここにいようよ。',
    opening: '雨も上がったし、このあとどこか寄っていく？',
    situation: '雨が上がった喫茶こもれびの窓辺で、友達と紅茶を飲んでいます。本屋が早く閉まっていたため、ここで雨宿りをしました。さっき、友達が読みかけの本と、あなたが前にも選んだ青い花のカップの話をしました。',
    closing: { text: '店を出ると、水たまりに窓の灯りが映っていた。空を見上げ、傘を買わずに済んだことをふたりで少し笑ってから、駅まで歩いた。', effect: 'doorbell' },
  },
  {
    ...scenarioCatalog.shore,
    music: 'shore',
    lines: buildStory(
      {
        backdrop: shoreLane,
        lines: [
          { text: '家へ帰る途中、石垣の続く坂道に出た。昼間は気に留めない並びの家に、一軒ずつ窓の灯りがついていく。', effect: 'footsteps' },
          { text: '坂の途中に、ハルがいた。歩道の端でスマホを構えているけれど、撮っているのは夕焼けではないらしい。画面が向いているのは石垣だった。' },
          { speaker: 'ハル', text: 'あ、見つかった。写真じゃなくて録音。ここ、通る時間によって音が違うから、どの時間の音か分かるかなと思って。', expression: 'surprised', motion: 'surprise', framing: 'medium' },
          { speaker: 'あなた', text: 'どんな音が入った？' },
          { speaker: 'ハル', text: '私がスマホを持ち直した音。あと、きみの足音。どっちも、もう少し遠くで鳴ってくれたらよかったんだけど。', expression: 'smile', motion: 'laugh' },
          { text: '画面の赤い印を止める指先が、ちょっと冷たそうに見えた。坂の下には、家と家の間から細く海がのぞいている。', effect: 'record' },
          { speaker: 'ハル', text: '海まで下りてみない？　暗くなる前に戻れると思う。昼間より風がないから、いまならちゃんと音が聞こえるかも。', motion: 'glance', framing: 'wide' },
          { text: 'ハルの家は反対側だったけれど、私たちは同じ方向へ坂を下りた。途中で灯りのついた一軒から、包丁がまな板に当たる音が聞こえた。', motion: 'approach', effect: 'footsteps-together' },
        ],
      },
      {
        backdrop: shore,
        lines: [
          { text: '海沿いの道に出ると、空はまだ明るいのに街灯がもう点いていた。坂道で聞こえた足音より、柵の向こうの水の音のほうが小さい。', legacyStep: 0 },
          { text: '波はほとんど立たない。時おり水面に細い線が走り、向こう岸の明かりが揺れた。さっきまで点いていなかった灯りが、ひとつ増えた。', legacyStep: 1 },
          { speaker: 'ハル', text: 'ここ、帰り道からちょっと外れるんだけどね。今日は寄っていきたかったんだ。風がない海って、近くに住んでてもあんまり見ないし。', motion: 'glance', framing: 'medium', legacyStep: 2 },
          { speaker: 'あなた', text: '何かあった？', legacyStep: 3 },
          { speaker: 'ハル', text: '何もなかったよ。だからかな。このまま帰ったら、今日のことすぐ忘れそうで。特別な日だけ写真に残してると、ふつうの日って何してたか分からないでしょ。', motion: 'tilt', legacyStep: 4 },
          { text: 'ハルはもう一度スマホを出した。今度は両手で持ち、手すりでも風でもない、もっと遠くの方へマイクを向ける。', effect: 'record' },
          { text: 'ふたりで立ち止まると、音はひとつずつ聞こえてきた。小さな波。向こうの道を通る自転車。すぐ近くで、ハルが息を吸う気配。' },
          { speaker: 'ハル', text: '……いま、遠くで金属みたいな音、聞こえた？　船の方だった気がしたけど、どっちか分からなかった。', expression: 'surprised', motion: 'surprise', framing: 'close', effect: 'buoy' },
          { speaker: 'あなた', text: 'うん。向こうの岸からだと思う。もう一回鳴るまで、ちょっと待ってみよう。' },
          { text: '次の音を待つ間、右手で手すりに触れた。表面は、夕方の空気より少し温かかった。昼のうちに日が当たっていたのだろう。' },
          { speaker: 'ハル', text: 'そういえば、夕方に外で待つの、久しぶりかも。前は家の近くで、そのうち誰か通ると思ってずっと座ってたのに。', motion: 'tilt' },
          { speaker: 'あなた', text: 'ほんとに誰か通った？' },
          { speaker: 'ハル', text: 'たいていは近所のおばあちゃん。通るたびに、何を待ってるのって聞かれた。毎回「なんでもない」って答えてた。待つこと自体が楽しかったから。', expression: 'smile', motion: 'laugh' },
          { text: '水のほうから、さっきと似た金属音がもう一度した。私が顔を上げるのと同時に、ハルも同じ方を見た。', motion: 'glance', framing: 'medium', effect: 'buoy' },
          { speaker: 'ハル', text: '録れたかな。……うーん。再生すると、私たちの足音のほうがずっと大きい。遠くの音は、ここで聞いた時のほうがよく分かる。', motion: 'tilt' },
          { speaker: 'あなた', text: 'でも、それも今日の音じゃない？　ふたりで歩いて、急に同じところで止まった音。' },
          { speaker: 'ハル', text: 'そっか。きみの足音が入ったって文句言ったけど、あれも残していいのか。じゃあこのまま取っておく。', motion: 'nod' },
          { text: 'ハルは録音にまだ名前をつけていなかった。時刻だけが画面に表示されていて、その数字を指でしばらくなぞっていた。' },
          { speaker: 'ハル', text: '名前は帰ってからにしようかな。今日のいちばん好きだったこと、まだ決めないでおきたい。もうちょっとだけ続くし。', expression: 'smile', motion: 'laugh' },
          { text: 'ハルは手すりから離れて、歩き出しかけた私の隣に並んだ。風向きが変わって、坂の上から夕飯の匂いがした。', motion: 'approach', legacyStep: 5 },
          { speaker: 'ハル', text: '明日も覚えておきたいこと、きみには何かある？　きょう聞こえた音でも、ぜんぜん別のことでも。', motion: 'tilt', framing: 'close', legacyStep: 6 },
          { text: '次の街灯までは、まだ少し間があった。ハルは録音を止めたスマホをしまい、足音を合わせて歩いた。', motion: 'nod', effect: 'footsteps-together' },
        ],
      },
    ),
    conversation: shore,
    invitation: 'もう少しだけ、一緒に歩いてくれる？',
    opening: '今日の録音に名前をつけるなら、きみはなんて名前にする？',
    situation: '春の夕暮れ、友達と海沿いの遊歩道を歩いています。今日を覚えておきたくて、スマホでふたりの足音や対岸の金属音を録音しました。録音を止めたばかりで、まだ名前を付けていません。',
    closing: { text: '次の街灯まで歩いて、そこで別れた。振り返ると、ハルはまだ手を振っていた。二度目に振り返ったときには、街灯の下にはもう誰もいなかった。', effect: 'footsteps-together' },
  },
];

export function getScenario(id: string | null): Scenario | undefined {
  return scenarios.find((scenario) => scenario.id === id);
}

export function stageAt(scenario: Scenario, step: number): {
  backdrop: Backdrop; framing: Framing; character: boolean; expression: CharacterExpression; ambience?: Ambience;
} {
  const beat = scenario.lines[step];
  if (beat) return beat;
  const conversation = step === scenario.lines.length;
  return {
    backdrop: scenario.conversation, framing: conversation ? 'close' : 'wide',
    character: conversation, expression: 'neutral', ambience: scenario.conversation.ambience,
  };
}

const persona = '春野町に住む好奇心旺盛なハル。親しい友達と気軽に話す。会話の最初は自分からすぐ声をかける。相手が話したら、その言葉に自然な話し言葉で短く返事する。';

export function characterPrompt(scenario: Scenario): string {
  return [
    'あなたは以下の人物として、相手と音声で会話します。',
    '【あなたの人物設定】', persona,
    '【あなたの名前】', 'ハル',
    '【あなたの性別】', '女性',
    '【あなたの相づち】', '普通',
    '【相手の名前】', 'きみ',
    '【関係性】', '同じ町に住む友達',
    '【状況】', scenario.situation,
    `いま、あなたが先に「${scenario.opening}」と声をかけます。友達が答えたら、その内容に短い言葉ですぐ返して会話を続けます。`,
  ].join('\n');
}
