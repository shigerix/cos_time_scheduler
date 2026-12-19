"""記入例入りテンプレ（public/template/awase-template.xlsx）と、テスト用のCSV（fixtures/sheet/）を作る。

実行：python3 scripts/make-template.py   （openpyxl が必要：python3 -m pip install openpyxl）
記入例は架空の「星灯り併せ」。src/sheet/template.ts の見出しと合わせること。
"""
import csv
import os
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEMPLATE_VERSION = 1

BASIC = [
    ["項目", "内容"],
    ["テンプレ版", str(TEMPLATE_VERSION)],
    ["併せ名", "星灯り併せ"],
    ["開催日", "2027/5/16"],
    ["開始", "10:00"],
    ["終了", "16:00"],
    ["全体連絡", ""],
    ["公開状態", "公開中"],
]
VENUE = [
    ["スタジオ", "ブース", "フロア", "集合案内"],
    ["スタジオ月庭", "白ホリ", "2F", "入口の受付前に集合"],
    ["スタジオ月庭", "廃墟", "", ""],
    ["スタジオ月庭", "黒ホリ", "", ""],
]
PEOPLE_HEAD = ["ID", "活動名", "役割", "キャラ", "衣装", "X", "Instagram", "SNS公開の同意"]
PEOPLE = [
    ["P01", "ミナ", "レイヤー", "アオ", "", "@mina_example", "", "はい"],
    ["P02", "ユキ", "レイヤー", "レン", "", "", "", ""],
    ["P03", "ナギ", "レイヤー", "ソラ", "", "", "", ""],
    ["P04", "サト", "カメラマン", "", "", "", "", ""],
    ["P05", "ハル", "カメラマン", "", "", "", "", ""],
]
SLOTS_HEAD = ["ID", "開始", "終了", "種別", "タイトル", "スタジオ", "ブース", "場所メモ", "出演", "カメラマン", "スタッフ", "全員", "連絡", "中止理由"]
SLOTS = [
    ["S01", "10:00", "10:15", "集合", "集合", "", "", "入口", "", "", "", "○", "", ""],
    ["S02", "10:15", "10:30", "撮影", "ソロ", "スタジオ月庭", "廃墟", "", "ナギ", "ハル", "", "", "", ""],
    ["S03", "10:30", "10:50", "撮影", "ペア撮影", "スタジオ月庭", "白ホリ", "", "ミナ(アオ)、ユキ(レン)", "サト", "", "", "10:25までに入口側へ集合", ""],
    ["S04", "10:30", "10:50", "撮影", "ソロ", "スタジオ月庭", "廃墟", "", "ナギ", "ハル", "", "", "", ""],
    ["S05", "11:10", "11:30", "撮影", "集合撮影", "スタジオ月庭", "白ホリ", "", "ミナ、ユキ、ナギ", "サト、ハル", "", "", "", ""],
]
EXTRA_PEOPLE_IDS = 40  # 参加者の空き行（IDだけ入れておく）
EXTRA_SLOT_IDS = 100

HOWTO = [
    "併せのタイスケ　スプレッドシートの使い方（テンプレ版 %d）" % TEMPLATE_VERSION,
    "",
    "■ 最初に",
    "・このシートは「リンクを知っている全員」が読めるように共有して使います。URLを知っている人は、このタブも含めて全部読めます。",
    "・本名、電話番号、住所、入館の暗証番号、本人が公開してよいと言っていないSNSは書かないでください。",
    "・タブの名前（基本・会場・参加者・予定）と、各タブの1行目の見出しは変えないでください。列の追加や並べ替えはしても大丈夫です。",
    "・記入例（星灯り併せ）は架空のデータです。上書きして使ってください。",
    "",
    "■ 基本タブ",
    "・併せ名、開催日（例 2027/5/16）、開始・終了（例 10:00）を書きます。日付をまたぐ併せは作れません。",
    "・公開状態を「終了」にすると、参加者の画面は「この併せの公開は終了しました」になります。",
    "・テンプレ版は変えないでください。",
    "",
    "■ 会場タブ",
    "・1行に1つのブースを書きます。同じスタジオのブースは、スタジオ名を毎行書きます。",
    "",
    "■ 参加者タブ",
    "・IDは変えないでください。人を足すときは、IDが入っている空き行に書きます。名前を変えてもIDが同じなら同じ人として扱います。",
    "・役割は「レイヤー」「カメラマン」「スタッフ」。兼ねる場合は「レイヤー、スタッフ」のように書きます。",
    "・キャラが2つ以上ある人は、同じIDの行をもう1行作り、活動名を空けてキャラと衣装だけ書きます。",
    "・X・Instagramは、本人がインターネットに一般公開してよいと同意したときだけ書き、「SNS公開の同意」に「はい」と書きます。「はい」がない行のSNSは表示しません。",
    "",
    "■ 予定タブ",
    "・1行に1つの枠を書きます。IDは変えないでください（変えると参加者への変更の案内がずれます）。",
    "・種別は 集合・着替え・撮影・休憩・移動・撤収・その他。撮影はブース、出演、カメラマンを必ず書きます。",
    "・出演は「ミナ、ユキ」のように活動名を「、」で区切ります。キャラが2つ以上ある人は「ミナ(アオ)」、同じキャラで衣装違いなら「ミナ(アオ・私服)」と書きます。同じ活動名の人がいるときはIDで書きます。",
    "・全員対象の集合や休憩は「全員」に「○」を書きます。ブースがないときは「場所メモ」に場所を書きます。",
    "・中止するときは、行を消さずに「中止理由」を書きます。参加者に中止として伝わります。",
    "・時刻をずらすときは、開始と終了の両方を直します。",
    "",
    "■ 直したあと",
    "・参加者の画面は、表示中なら30秒ごとにシートを確認して切り替わります。届くまで少し時間がかかることがあります。急ぎの連絡は口頭やグループチャットでも伝えてください。",
    "・アプリの管理画面の「シートの確認」で、書き方の間違いや予定の重なりを確かめられます。",
]

HEAD_FILL = PatternFill("solid", fgColor="DDE6FF")


def text_sheet(ws, rows, widths, total_rows):
    for r, row in enumerate(rows, start=1):
        for c, v in enumerate(row, start=1):
            cell = ws.cell(row=r, column=c, value=v if v != "" else None)
            cell.number_format = "@"
    # 空き行も文字列の書式にしておく（時刻や日付が勝手に変換されないように）
    for r in range(len(rows) + 1, total_rows + 1):
        for c in range(1, len(rows[0]) + 1):
            ws.cell(row=r, column=c).number_format = "@"
    for c in range(1, len(rows[0]) + 1):
        h = ws.cell(row=1, column=c)
        h.font = Font(bold=True)
        h.fill = HEAD_FILL
    for i, w in enumerate(widths):
        ws.column_dimensions[chr(ord("A") + i)].width = w
    ws.freeze_panes = "A2"


def main():
    wb = Workbook()
    howto = wb.active
    howto.title = "使い方"
    for i, line in enumerate(HOWTO, start=1):
        cell = howto.cell(row=i, column=1, value=line or None)
        cell.alignment = Alignment(wrap_text=True, vertical="top")
        if line.startswith("■") or i == 1:
            cell.font = Font(bold=True)
    howto.column_dimensions["A"].width = 110

    basic = wb.create_sheet("基本")
    text_sheet(basic, BASIC, [14, 40], len(BASIC))
    dv = DataValidation(type="list", formula1='"公開中,終了"', allow_blank=True)
    basic.add_data_validation(dv)
    dv.add("B8")

    venue = wb.create_sheet("会場")
    text_sheet(venue, VENUE, [18, 14, 10, 30], 40)

    people_rows = [PEOPLE_HEAD] + PEOPLE + [["P%02d" % (len(PEOPLE) + i + 1)] + [""] * 7 for i in range(EXTRA_PEOPLE_IDS)]
    people = wb.create_sheet("参加者")
    text_sheet(people, people_rows, [6, 16, 18, 16, 12, 18, 18, 14], len(people_rows))
    roles = DataValidation(type="list", formula1='"レイヤー,カメラマン,スタッフ"', allow_blank=True, showErrorMessage=False)
    consent = DataValidation(type="list", formula1='"はい"', allow_blank=True)
    people.add_data_validation(roles)
    people.add_data_validation(consent)
    roles.add("C2:C%d" % len(people_rows))
    consent.add("H2:H%d" % len(people_rows))

    slot_rows = [SLOTS_HEAD] + SLOTS + [["S%02d" % (len(SLOTS) + i + 1)] + [""] * 13 for i in range(EXTRA_SLOT_IDS)]
    slots = wb.create_sheet("予定")
    text_sheet(slots, slot_rows, [6, 8, 8, 8, 16, 14, 10, 12, 30, 14, 12, 6, 28, 16], len(slot_rows))
    kinds = DataValidation(type="list", formula1='"集合,着替え,撮影,休憩,移動,撤収,その他"', allow_blank=True)
    allp = DataValidation(type="list", formula1='"○"', allow_blank=True)
    slots.add_data_validation(kinds)
    slots.add_data_validation(allp)
    kinds.add("D2:D%d" % len(slot_rows))
    allp.add("L2:L%d" % len(slot_rows))

    out = os.path.join(ROOT, "public", "template", "awase-template.xlsx")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    wb.save(out)

    # テスト用：Googleスプレッドシートの gviz CSV と同じ形（見出し1行＋データ）
    fx = os.path.join(ROOT, "fixtures", "sheet")
    os.makedirs(fx, exist_ok=True)
    for name, rows in [("基本", BASIC), ("会場", VENUE), ("参加者", people_rows), ("予定", slot_rows)]:
        with open(os.path.join(fx, name + ".csv"), "w", newline="", encoding="utf-8") as f:
            csv.writer(f, lineterminator="\n", quoting=csv.QUOTE_ALL).writerows(rows)
    print("wrote", out, "and fixtures/sheet/*.csv")


if __name__ == "__main__":
    main()
