import * as fs from 'fs';
import * as path from 'path';
import { getSettingsNavigationLinks, isSettingsTabActive, SETTINGS_HR_PATHS, showsSettingsTabs } from './settings-navigation-links';

describe('Settings Navigation & Layout Regression Tests', () => {
  describe('getSettingsNavigationLinks', () => {
    it('always includes Overview as the first link', () => {
      const links = getSettingsNavigationLinks(() => false);
      expect(links).toHaveLength(1);
      expect(links[0]).toEqual({ name: 'Overview', href: '/settings' });
    });

    it('lists only system administration tabs, even for someone holding every permission', () => {
      const everything = () => true;
      expect(getSettingsNavigationLinks(everything).map((l) => [l.name, l.href])).toEqual([
        ['Overview', '/settings'],
        ['Users', '/settings/users'],
        ['Roles', '/settings/roles'],
        ['Permissions', '/settings/permissions'],
        ['Delegations', '/settings/delegations'],
        ['Pricing', '/settings/pricing'],
        ['Reference Data', '/settings/reference-data'],
        ['Working hours', '/settings/working-hours'],
        ['Attendance', '/settings/attendance'],
        ['Mentoring Activities', '/settings/mentoring-activities'],
        ['Audit', '/settings/audit'],
      ]);
    });

    it('leaves out the HR pages, which have their own sidebar links', () => {
      const links = getSettingsNavigationLinks(() => true).map((l) => l.href);
      for (const hr of SETTINGS_HR_PATHS) expect(links).not.toContain(hr);
    });

    it('shows only the tabs a person may open', () => {
      const links = getSettingsNavigationLinks((p) => p === 'pricing.manage');
      expect(links.map((l) => l.name)).toEqual(['Overview', 'Pricing']);
    });
  });

  describe('where the tabs show and which is current', () => {
    it('hides the tabs on the Overview hub and on the HR pages', () => {
      expect(showsSettingsTabs('/settings')).toBe(false);
      expect(showsSettingsTabs('/settings/performance')).toBe(false);
      expect(showsSettingsTabs('/settings/employees/abc')).toBe(false);
      expect(showsSettingsTabs('/settings/users')).toBe(true);
      expect(showsSettingsTabs('/settings/roles/123')).toBe(true);
    });

    it('marks a tab current on its sub-pages, and Overview only on the hub', () => {
      expect(isSettingsTabActive('/settings/roles', '/settings/roles/123')).toBe(true);
      expect(isSettingsTabActive('/settings', '/settings/roles')).toBe(false);
      expect(isSettingsTabActive('/settings/users', '/settings/users-x')).toBe(false);
    });
  });

  describe('Single-Source-of-Truth Architecture Regression', () => {
    const settingsDir = path.resolve(__dirname);

    it('verifies that SettingsLayout is the sole renderer of SettingsNavigation', () => {
      const layoutPath = path.join(settingsDir, 'layout.tsx');
      expect(fs.existsSync(layoutPath)).toBe(true);
      const layoutContent = fs.readFileSync(layoutPath, 'utf8');

      // SettingsLayout must render SettingsNavigation
      expect(layoutContent).toContain('SettingsNavigation');
      expect(layoutContent).toContain('<SettingsNavigation />');
      expect(layoutContent).toContain('{children}');
    });

    it('guarantees that no individual page component renders a duplicate SettingsNavigation', () => {
      function findPageFiles(dir: string): string[] {
        let results: string[] = [];
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            results = results.concat(findPageFiles(fullPath));
          } else if (entry.name === 'page.tsx') {
            results.push(fullPath);
          }
        }
        return results;
      }

      const pageFiles = findPageFiles(settingsDir);
      expect(pageFiles.length).toBeGreaterThan(0);

      const violatingPages: string[] = [];

      for (const file of pageFiles) {
        const content = fs.readFileSync(file, 'utf8');
        if (content.includes('<SettingsNavigation') || content.includes('SettingsNavigation')) {
          const relativePath = path.relative(settingsDir, file);
          violatingPages.push(relativePath);
        }
      }

      // Zero settings pages should import or render SettingsNavigation
      expect(violatingPages).toEqual([]);
    });

    it('specifically verifies performance, candidates, onboarding, and vacancies pages', () => {
      const targetPages = [
        'performance/page.tsx',
        'candidates/page.tsx',
        'onboarding/page.tsx',
        'vacancies/page.tsx',
      ];

      for (const pageRelPath of targetPages) {
        const filePath = path.join(settingsDir, pageRelPath);
        expect(fs.existsSync(filePath)).toBe(true);
        const content = fs.readFileSync(filePath, 'utf8');

        expect(content).not.toContain('<SettingsNavigation');
        expect(content).not.toContain('SettingsNavigation');
      }
    });
  });
});
