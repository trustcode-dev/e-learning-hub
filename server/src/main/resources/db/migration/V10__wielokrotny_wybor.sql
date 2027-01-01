-- R-118: pytanie wielokrotnego wyboru — trzeba zaznaczyć wszystkie odpowiedzi z kolumny answers (każda to osobna dobra opcja),
-- żadnej z wrong. Punktacja „wszystko albo nic”. Zwykłe pytanie: answers to zamienniki jednej odpowiedzi.
ALTER TABLE item ADD COLUMN multi INTEGER NOT NULL DEFAULT 0;
