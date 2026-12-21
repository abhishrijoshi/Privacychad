-- What code a bot runs on its computer may reach, and the sites allowed on Limited.
ALTER TABLE "user" ADD COLUMN "networkAccess" TEXT NOT NULL DEFAULT 'limited';
ALTER TABLE "user" ADD COLUMN "allowedSites" TEXT[] NOT NULL DEFAULT ARRAY['registry.npmjs.org', 'registry.yarnpkg.com', 'pypi.org', 'files.pythonhosted.org', 'crates.io', 'static.crates.io', 'index.crates.io', 'proxy.golang.org', 'sum.golang.org', 'rubygems.org', 'repo.maven.apache.org', 'repo1.maven.org', 'github.com', '*.github.com', '*.githubusercontent.com', 'codeload.github.com']::TEXT[];
