-- The platform template sold in only three currencies, which left most
-- creators with no matching choice. A project that still holds the old
-- template takes the wider list; a project that saved its own copy keeps it.
UPDATE offer_option
SET currencies = ARRAY[
      'USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'CHF', 'CNY', 'INR', 'BRL'
    ],
    updated_at = now()
WHERE currencies = ARRAY['USD', 'EUR', 'GBP'];
