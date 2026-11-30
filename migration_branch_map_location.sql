-- Add map coordinates without changing or removing existing branch records.
BEGIN;

ALTER TABLE branches ADD COLUMN IF NOT EXISTS latitude NUMERIC(10,8);
ALTER TABLE branches ADD COLUMN IF NOT EXISTS longitude NUMERIC(11,8);
ALTER TABLE branches ADD COLUMN IF NOT EXISTS map_address TEXT;
ALTER TABLE branches ADD COLUMN IF NOT EXISTS place_id VARCHAR(200);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname='branches_latitude_valid' AND conrelid='branches'::regclass
    ) THEN
        ALTER TABLE branches ADD CONSTRAINT branches_latitude_valid
            CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90);
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname='branches_longitude_valid' AND conrelid='branches'::regclass
    ) THEN
        ALTER TABLE branches ADD CONSTRAINT branches_longitude_valid
            CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180);
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname='branches_location_pair' AND conrelid='branches'::regclass
    ) THEN
        ALTER TABLE branches ADD CONSTRAINT branches_location_pair
            CHECK ((latitude IS NULL) = (longitude IS NULL));
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname='branches_map_address_nonempty' AND conrelid='branches'::regclass
    ) THEN
        ALTER TABLE branches ADD CONSTRAINT branches_map_address_nonempty
            CHECK (map_address IS NULL OR BTRIM(map_address) <> '');
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_branches_active_location ON branches(is_active)
    WHERE latitude IS NOT NULL AND longitude IS NOT NULL;

COMMIT;
