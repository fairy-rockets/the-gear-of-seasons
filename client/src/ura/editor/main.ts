import AnnotationDrawer from './AnnotationDrawer';
import Editor from './Editor';
import Preview from './Preview';
import Uploader from './Uploader';
import initSubjectMonthDayPopover from './SubjectMonthDayPopover';

function newEditor(): Editor {
  const title = document.getElementById('title') as HTMLInputElement;
  const date = document.getElementById('date') as HTMLInputElement;
  const subjectMonthDay = document.getElementById('subject-month-day') as HTMLInputElement;
  const menu = document.getElementById('subject-month-day-menu') as HTMLElement;
  initSubjectMonthDayPopover(date, menu);
  const author = document.getElementById('author') as HTMLSelectElement;
  const status = document.getElementById('status') as HTMLSelectElement;
  const tier = document.getElementById('tier') as HTMLSelectElement;
  const series = document.getElementById('series') as HTMLInputElement;
  const text = document.getElementById('text') as HTMLTextAreaElement;
  const intent = document.getElementById('intent') as HTMLTextAreaElement;
  const save = document.getElementById('save') as HTMLButtonElement;
  const del = document.getElementById('delete') as HTMLButtonElement;
  return new Editor(title, date, subjectMonthDay, author, status, tier, series, text, intent, save, del);
}

function newPreview(): Preview {
  return new Preview(document.getElementById('preview') as HTMLDivElement);
}

// 注釈の引き出しは、本文の入力欄（左の列）の上にかぶせる。
function newAnnotationDrawer(): AnnotationDrawer {
  return new AnnotationDrawer(
    document.querySelector('.editor-wrapper') as HTMLElement,
    document.getElementById('preview') as HTMLDivElement);
}

function newUploader(): Uploader {
  return new Uploader(document.body, document.getElementById('upload') as HTMLInputElement);
}

let editor: Editor | null = null;
let preview: Preview | null = null;
let uploader: Uploader | null = null;
let drawer: AnnotationDrawer | null = null;

export default function main() {
  editor = newEditor();
  preview = newPreview();
  uploader = newUploader();
  drawer = newAnnotationDrawer();
  editor.init(preview, drawer);
  preview.init(editor, drawer);
  uploader.init(editor);
  drawer.init(editor);
}