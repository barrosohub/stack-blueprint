// Compares the profiles with stack.yaml: npm packages, and the `rust`, `go`, and `python` sections.

function preReleaseFailures(section, specs) {
  return Object.entries(specs).flatMap(([name, { min, current, pre_1_0 }]) => {
    const label = `stack.yaml: ${section}.${name}`;
    if (!current.startsWith("0.")) {
      return pre_1_0 ? [`${label} is ${current}, so pre_1_0 must go`] : [];
    }
    const minor = Number(current.split(".")[1]);
    const failures = [];
    if (!pre_1_0) {
      failures.push(`${label} is below 1.0 and needs a reason in pre_1_0`);
    }
    if (
      !min.startsWith(`>=0.${minor}.`) ||
      !min.endsWith(` <0.${minor + 1}.0`)
    ) {
      failures.push(`${label} must stay inside the 0.${minor} minor`);
    }
    return failures;
  });
}

function settingFailures(profileDocuments, expectedByKey) {
  return [...profileDocuments].flatMap(([path, { requirements }]) =>
    (requirements.settings ?? []).flatMap((setting) => {
      const expected = expectedByKey[`${setting.file}: ${setting.key}`];
      const declared = setting.min_version ?? setting.any_of.join(" or ");
      return expected && declared !== expected
        ? [
            `${path}: ${setting.id} expects ${declared}, but stack.yaml says ${expected}`,
          ]
        : [];
    }),
  );
}

export function goContractFailures({ go }, profileDocuments) {
  return [
    ...preReleaseFailures("go.modules", go.modules),
    ...preReleaseFailures("go.tools", go.tools),
    ...settingFailures(profileDocuments, { "go.mod: go": go.toolchain.min }),
  ];
}

export function pythonContractFailures({ python }, profileDocuments) {
  return [
    ...preReleaseFailures("python.packages", python.packages),
    ...preReleaseFailures("python.tools", python.tools),
    ...settingFailures(profileDocuments, {
      "pyproject.toml: project.requires-python": python.toolchain.min,
    }),
  ];
}

export function rustContractFailures(stack, profileDocuments) {
  const { toolchain, crates, tools } = stack.rust;
  const failures = [
    ...preReleaseFailures("rust.crates", crates),
    ...preReleaseFailures("rust.tools", tools),
  ];

  for (const [path, { requirements }] of profileDocuments) {
    for (const { id, ecosystem, any_of } of requirements.packages) {
      if (ecosystem !== "cargo") continue;
      for (const name of any_of) {
        if (!crates[name]) {
          failures.push(`${path}: ${id} names ${name}, which stack.yaml lacks`);
        }
      }
    }
  }
  return [
    ...failures,
    ...settingFailures(profileDocuments, {
      "rust-toolchain.toml: toolchain.channel": toolchain.min,
      "Cargo.toml: package.edition": toolchain.edition,
    }),
  ];
}

/** Every version that stack.yaml installs of each npm package, and the range that it accepts. */
export function npmPackages({ rust, go, python, watching, ...stack }) {
  const packages = new Map();
  const add = (name, { current, min }) => {
    const known = packages.get(name) ?? { versions: new Set() };
    if (current) known.versions.add(current);
    packages.set(name, { ...known, min: known.min ?? min });
  };

  (function visit(node) {
    if (!node || typeof node !== "object") return;
    if (typeof node.install === "string") {
      const specs = node.install.split(" ").filter((spec) => spec[0] !== "-");
      for (const [index, spec] of specs.entries()) {
        const [, name, pin] = spec.match(/^(@?[^@]+)(?:@[\^~]?(.+))?$/);
        // `current` and `min` belong to the first package of `install`.
        if (index === 0) add(name, node);
        if (pin) add(name, { current: pin });
      }
    }
    if (node.tooling_current) {
      add(node.tooling, {
        current: node.tooling_current,
        min: node.tooling_min,
      });
    }
    Object.values(node).forEach(visit);
  })(stack);

  // stack.yaml has these versions under other names.
  const { electron, tauri, cloudflare_workers_static_assets } = stack.targets;
  const { storybook } = stack.test.component_platform;
  add("@cloudflare/vite-plugin", {
    current: cloudflare_workers_static_assets.vite_plugin_current,
    min: cloudflare_workers_static_assets.vite_plugin_min,
  });
  add("@electron-forge/cli", {
    current: electron.forge_current,
    min: electron.forge_min,
  });
  add("@storybook/addon-a11y", storybook);
  add("@storybook/react-vite", storybook);
  add("@tauri-apps/api", tauri);
  add("@tauri-apps/cli", tauri);
  return packages;
}

// Reads what the profiles use: ">=1.2.3 <2.0.0", or one exact version. It refuses a range that it cannot read.
function accepts(range, version) {
  return range.split(" ").every((clause) => {
    const [, operator, ...limit] =
      clause.match(/^(>=|<|)(\d+)\.(\d+)\.(\d+)$/) ?? [];
    const parts = version.match(/^(\d+)\.(\d+)\.(\d+)$/)?.slice(1);
    if (limit.length === 0 || !parts) return false;
    const order =
      parts.map((part, index) => part - limit[index]).find(Boolean) ?? 0;
    if (operator === ">=") return order >= 0;
    return operator === "<" ? order < 0 : order === 0;
  });
}

export function npmContractFailures(packages, profileDocuments) {
  return [...profileDocuments].flatMap(([path, { requirements }]) =>
    requirements.packages
      .filter(({ ecosystem, min_version }) => !ecosystem && min_version)
      .flatMap(({ id, any_of, min_version: range }) =>
        any_of.flatMap((name) => {
          const { min, versions = new Set() } = packages.get(name) ?? {};
          if (versions.size === 0) {
            return [`${path}: ${id} names ${name}, which stack.yaml lacks`];
          }
          const expects = `${path}: ${id} expects ${range}, but stack.yaml`;
          return [
            ...[...versions]
              .filter((version) => !accepts(range, version))
              .map((version) => `${expects} installs ${name}@${version}`),
            ...(min !== range
              ? [`${expects} says ${min ?? "no minimum"}`]
              : []),
          ];
        }),
      ),
  );
}
