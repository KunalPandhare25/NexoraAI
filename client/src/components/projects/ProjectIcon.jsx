import { Folder, Briefcase, BookOpen, CodeXml, Rocket, Heart } from "lucide-react";

const icons = { folder: Folder, briefcase: Briefcase, book: BookOpen, code: CodeXml, rocket: Rocket, heart: Heart };

export default function ProjectIcon({ icon, color, size = 16 }) {
  const Icon = Object.hasOwn(icons, icon) ? icons[icon] : Folder;
  return <Icon size={size} aria-hidden="true" className="project-icon" data-color={color} />;
}
