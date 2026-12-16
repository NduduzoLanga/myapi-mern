import argparse
import json
import re
from pathlib import Path

import pymupdf as fitz


ROOT = Path(__file__).resolve().parents[1]
ASSESSMENTS_DIR = ROOT / "public" / "assessments"
FINAL_QUESTIONS = {
    "grades-10-12": (
        "Given an unsorted array of integers and a target sum T, describe an O(n) "
        "algorithm using a Hash Set to determine whether any two distinct elements "
        "in the array add up to T."
    ),
}
QUESTION_HEADING = re.compile(r"^Question\s+(\d+)\s*\[", re.IGNORECASE)
FIGURE_CAPTION = re.compile(
    r"^Figure\s+([\w.-]+):?.*?\bQuestions?\s+(\d+)\D+(\d+)",
    re.IGNORECASE,
)


def lines_with_rectangles(page):
    for block in page.get_text("dict")["blocks"]:
        for line in block.get("lines", []):
            text = "".join(span["text"] for span in line["spans"]).strip()
            if text:
                yield text, fitz.Rect(line["bbox"])


def clean_text(value):
    return re.sub(r"\s+", " ", value.replace("\ufffd", "-")).strip()


def make_question_pdf(source, question_clip, figure_clips, output_path, question_label=""):
    width = question_clip.width
    gap = 14
    total_height = question_clip.height + sum(clip.height for _, clip in figure_clips)
    total_height += gap * len(figure_clips)
    output = fitz.open()
    page = output.new_page(width=width, height=total_height)
    y = 0

    for source_page_number, clip in figure_clips:
        page.show_pdf_page(
            fitz.Rect(0, y, width, y + clip.height),
            source,
            source_page_number,
            clip=clip,
        )
        y += clip.height + gap

    question_y = y
    page.show_pdf_page(
        fitz.Rect(0, y, width, y + question_clip.height),
        source,
        question_clip.page_number,
        clip=question_clip.rect,
    )
    if question_label:
        page.draw_rect(
            fitz.Rect(4, question_y + 3, 185, question_y + 25),
            color=None,
            fill=(1, 1, 1),
            overlay=True,
        )
        page.insert_text(
            (7, question_y + 18),
            question_label,
            fontsize=12,
            color=(0, 0, 0),
        )
    output.save(output_path, garbage=4, deflate=True)
    output.close()


class QuestionClip:
    def __init__(self, page_number, rect):
        self.page_number = page_number
        self.rect = rect

    @property
    def width(self):
        return self.rect.width

    @property
    def height(self):
        return self.rect.height


def extract_exam(definition_id, question_data):
    source_path = ASSESSMENTS_DIR / f"{definition_id}.pdf"
    if not source_path.exists():
        raise FileNotFoundError(f"Missing assessment PDF: {source_path}")

    source = fitz.open(source_path)
    headings = {}
    figure_assets = []
    for page_number, page in enumerate(source):
        page_lines = list(lines_with_rectangles(page))
        page_headings = []
        for text, rect in page_lines:
            question_match = QUESTION_HEADING.match(text)
            if question_match:
                question_number = int(question_match.group(1))
                page_headings.append((question_number, rect))
            figure_match = FIGURE_CAPTION.match(text)
            if figure_match:
                figure_assets.append({
                    "id": figure_match.group(1),
                    "start": int(figure_match.group(2)),
                    "end": int(figure_match.group(3)),
                    "page": page_number,
                    "caption_y": rect.y0,
                    "caption": clean_text(text),
                })

        page_headings.sort(key=lambda item: item[1].y0)
        for index, (question_number, heading_rect) in enumerate(page_headings):
            next_y = (
                page_headings[index + 1][1].y0 - 8
                if index + 1 < len(page_headings)
                else page.rect.height - 58
            )
            clip = fitz.Rect(
                45,
                max(0, heading_rect.y0 - 10),
                page.rect.width - 45,
                max(heading_rect.y0 + 50, next_y),
            )
            headings[question_number] = QuestionClip(page_number, clip)

            prompt = clean_text(page.get_text("text", clip=clip, sort=True))
            prompt = re.sub(r"^Azania Paragon Institute.*$", "", prompt)
            if definition_id == "grades-7-9" and question_number == 17:
                prompt = prompt.replace(
                    "Question 17 [Multiple Choice]",
                    "Question 17 [Short Answer]",
                )
                final_question_mark = prompt.rfind("?")
                if final_question_mark >= 0:
                    prompt = prompt[:final_question_mark + 1]
            question_data[definition_id][str(question_number)] = {
                "prompt": prompt[:5000],
                "figureContext": "",
            }

    for question_number in range(1, 43):
        if question_number not in headings:
            final_question = FINAL_QUESTIONS.get(definition_id)
            if question_number == 42 and final_question:
                page = fitz.open()
                prompt_page = page.new_page(width=595, height=250)
                prompt_page.insert_text((32, 38), "Question 42 [Open-Ended]", fontsize=12)
                prompt_page.insert_textbox(
                    fitz.Rect(32, 54, 560, 190),
                    final_question,
                    fontsize=11,
                    lineheight=1.5,
                )
                page_path = ASSESSMENTS_DIR / f".{definition_id}-question-42-source.pdf"
                page.save(page_path)
                prompt_page_number = 0
                clip = QuestionClip(prompt_page_number, fitz.Rect(30, 25, 565, 205))
                headings[question_number] = (page, clip, page_path)
                question_data[definition_id][str(question_number)] = {
                    "prompt": f"Question 42 [Open-Ended] {final_question}",
                    "figureContext": "",
                }
                continue
            raise ValueError(f"{definition_id} is missing question {question_number}.")

    output_dir = ASSESSMENTS_DIR / "questions" / definition_id
    output_dir.mkdir(parents=True, exist_ok=True)
    for question_number in range(1, 43):
        entry = headings[question_number]
        if isinstance(entry, tuple):
            source_doc, question_clip, temp_path = entry
            local_figure_clips = []
        else:
            source_doc = source
            question_clip = entry
            temp_path = None
            page = source[question_clip.page_number]
            local_figure_clips = []
            for figure in figure_assets:
                if figure["start"] <= question_number <= figure["end"]:
                    figure_page = source[figure["page"]]
                    figure_rect = fitz.Rect(
                        45,
                        max(0, figure["caption_y"] - 120),
                        figure_page.rect.width - 45,
                        min(figure_page.rect.height - 35, figure["caption_y"] + 12),
                    )
                    local_figure_clips.append((figure["page"], figure_rect))
                    figure_text = clean_text(
                        figure_page.get_text("text", clip=figure_rect, sort=True)
                    )
                    question_data[definition_id][str(question_number)]["figureContext"] = (
                        f"{figure['caption']} {figure_text[:1200]}"
                    )

        output_path = output_dir / f"question-{question_number}.pdf"
        question_label = (
            "Question 17 [Short Answer]"
            if definition_id == "grades-7-9" and question_number == 17
            else ""
        )
        make_question_pdf(
            source_doc,
            question_clip,
            local_figure_clips,
            output_path,
            question_label,
        )
        if temp_path:
            temp_path.unlink(missing_ok=True)
            source_doc.close()

    source.close()


def main():
    parser = argparse.ArgumentParser(
        description="Create one-question assessment PDFs and AI scoring prompt data."
    )
    parser.add_argument(
        "--questions-output",
        required=True,
        type=Path,
        help="Path for the generated assessmentQuestions.json server module.",
    )
    args = parser.parse_args()
    question_data = {
        "grades-4-6": {},
        "grades-7-9": {},
        "grades-10-12": {},
    }

    for definition_id in question_data:
        extract_exam(definition_id, question_data)

    args.questions_output.parent.mkdir(parents=True, exist_ok=True)
    args.questions_output.write_text(
        json.dumps(question_data, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Generated 126 question PDFs and {args.questions_output}")


if __name__ == "__main__":
    main()
