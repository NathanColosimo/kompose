export function nameInitials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("");
}

export function settingsInitials(name: string) {
  return nameInitials(name).slice(0, 2).toUpperCase();
}
