CREATE TABLE IF NOT EXISTS news_articles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 140),
 slug text NOT NULL UNIQUE CHECK(length(slug) BETWEEN 1 AND 160),
 summary text NOT NULL CHECK(length(summary) BETWEEN 1 AND 320),
 body text NOT NULL CHECK(length(body) BETWEEN 1 AND 12000),
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published')),
 published_at timestamptz,
 created_by uuid REFERENCES users(id) ON DELETE SET NULL,
 updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS news_articles_publication ON news_articles(status,published_at DESC,created_at DESC);
INSERT INTO news_articles(title,slug,summary,body,status,published_at)
VALUES
('OneDock Life coming soon','onedock-life-coming-soon',
 'A new place to organise the important details of everyday life — from personal documents and information to bills, renewals and important dates.',
 'OneDock Life is coming soon. It is being designed as a connected personal life-management space for important documents, personal information, bills, renewals and important dates, with documents stored alongside your OneDock files.',
 'published',now()),
('OneDock Website Backup coming soon','onedock-website-backup-coming-soon',
 'A simpler way to protect your website with secure backups and a clear path to recovery.',
 'OneDock Website Backup is coming soon. The upcoming add-on is planned to help website owners protect their sites with managed backups and recovery tools, bringing another important part of your digital world into OneDock.',
 'published',now()),
('OneDock Finance coming soon','onedock-finance-coming-soon',
 'A connected space to keep track of your finances, payments and important financial records.',
 'OneDock Finance is coming soon. We are planning a personal finance workspace to help bring financial information, payments and important records together in one organised place.',
 'published',now())
ON CONFLICT(slug) DO NOTHING;
