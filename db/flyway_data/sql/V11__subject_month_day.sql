ALTER TABLE "moments"
  ADD COLUMN "subject_month_day" text,
  ADD CONSTRAINT "moments_subject_month_day_check" CHECK (
    "subject_month_day" IS NULL OR (
      length("subject_month_day") = 5
      AND "subject_month_day" ~ '^(02-(0[1-9]|[12][0-9])|(04|06|09|11)-(0[1-9]|[12][0-9]|30)|(01|03|05|07|08|10|12)-(0[1-9]|[12][0-9]|3[01]))$'
    )
  );
