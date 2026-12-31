import type { tagIconNames } from "@kompose/api/routers/tag/colors";
import type { LucideIcon } from "lucide-react-native";
import Bell from "lucide-react-native/icons/bell";
import Book from "lucide-react-native/icons/book";
import Briefcase from "lucide-react-native/icons/briefcase";
import Bug from "lucide-react-native/icons/bug";
import Calendar from "lucide-react-native/icons/calendar";
import ClipboardList from "lucide-react-native/icons/clipboard-list";
import Code from "lucide-react-native/icons/code";
import Coffee from "lucide-react-native/icons/coffee";
import Flag from "lucide-react-native/icons/flag";
import Flame from "lucide-react-native/icons/flame";
import Heart from "lucide-react-native/icons/heart";
import Home from "lucide-react-native/icons/house";
import Lightbulb from "lucide-react-native/icons/lightbulb";
import ListTodo from "lucide-react-native/icons/list-todo";
import Rocket from "lucide-react-native/icons/rocket";
import CheckSquare from "lucide-react-native/icons/square-check-big";
import Star from "lucide-react-native/icons/star";
import Tag from "lucide-react-native/icons/tag";
import Target from "lucide-react-native/icons/target";
import Zap from "lucide-react-native/icons/zap";

export type TagIconName = (typeof tagIconNames)[number];

export const tagIconMap: Record<TagIconName, LucideIcon> = {
  Bell,
  Book,
  Briefcase,
  Bug,
  Calendar,
  CheckSquare,
  ClipboardList,
  Code,
  Coffee,
  Flag,
  Flame,
  Heart,
  Home,
  Lightbulb,
  ListTodo,
  Rocket,
  Star,
  Tag,
  Target,
  Zap,
};
