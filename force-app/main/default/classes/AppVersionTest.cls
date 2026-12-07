@IsTest
private class AppVersionTest {
  // CORE-6.16: Help shows the installed version as major.minor.
  @IsTest
  static void theInstalledVersionIsSaidAsMajorDotMinor() {
    AppVersion.installed = new Version(1, 4);
    Assert.areEqual('1.4', AppVersion.installedVersion());
  }

  // CORE-6.16: outside an installed package there is no version to show, and asking never
  // stops the request. Both ways: without a namespace, and in an org that has it but where nothing
  // is installed (the test org, made with the namespace since 2026-12-06), where the licence
  // check refuses the org's own namespace (AppVersion.isInstalled).
  @IsTest
  static void outsideAPackageThereIsNone() {
    Assert.isNull(AppVersion.installedVersion());
  }
}
