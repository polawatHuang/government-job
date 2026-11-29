// The curated starter question bank (original practice questions in the ภาค ก. format).
import { ANALYTIC } from './question-bank-analytic.js';
import { CIVIL, ENGLISH } from './question-bank-english-civil.js';

export const QUESTION_BANK = [...ANALYTIC, ...ENGLISH, ...CIVIL];
export const BANK_NOTE = 'แนวข้อสอบต้นฉบับโดยทีมงานสอบติด.ไทย (ไม่ใช่ข้อสอบจริงของ ก.พ.)';
