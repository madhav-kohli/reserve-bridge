
# 🍽️ ReserveBridge

### 🚀 A Smarter Way to Manage Your Restaurant

![Typing SVG](https://readme-typing-svg.demolab.com?font=Fira+Code&weight=600&size=22&pause=1000&color=F97316&center=true&vCenter=true&width=650&lines=Restaurant+Management+Made+Simple;Smart+Reservations+%7C+POS+%7C+KOT;Manage+Tables%2C+Orders+%26+Billing;One+Platform.+Complete+Control.)

![Project](https://img.shields.io/badge/Project-ReserveBridge-orange?style=for-the-badge)
![Status](https://img.shields.io/badge/Status-Active-brightgreen?style=for-the-badge)
![Platform](https://img.shields.io/badge/Platform-Web-blue?style=for-the-badge)
![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)

**ReserveBridge** is a full-stack restaurant management system designed to simplify everyday restaurant operations. It brings reservations, table management, POS, Kitchen Order Tickets (KOT), billing, menu management and inventory tracking into one centralized platform.

🌐 **Live Demo:** [ReserveBridge](https://reserve-bridge.onrender.com/)

💻 **GitHub Repository:** [ReserveBridge Source Code](https://github.com/madhav-kohli/reserve-bridge)

---

## ✨ Key Features

### 📅 Smart Reservation Management
- Manage walk-in, phone and online reservations.
- Track booking statuses: Held, Confirmed, Seated, Completed, Cancelled and Expired.
- Maintain guest details and reservation history.
- Search bookings using guest names and booking codes.
- Manage reservations from a centralized dashboard.

### 🪑 Interactive Table Management
- Visual restaurant floor plan.
- Organize tables into different dining areas.
- Monitor table availability and occupancy.
- Manage seating capacity.
- Assign guests to available tables.
- Arrange restaurant tables according to the floor layout.

### 🍔 Point of Sale (POS)
- Interactive restaurant POS interface.
- Browse dishes through menu categories.
- Search and filter menu items.
- Select tables and add dishes to orders.
- Manage active table checks.
- Add special kitchen instructions.

### 👨‍🍳 Kitchen Order Ticket (KOT)
- Generate Kitchen Order Tickets.
- Send order details to the kitchen workflow.
- Organize food orders for preparation.
- Improve coordination between restaurant staff and kitchen operations.

### 🧾 Billing & Payment Tracking
- Generate restaurant bills.
- GST calculation support.
- Track payment status.
- Mark payments as Paid or Unpaid.
- Maintain billing and order records.

*Note: Payment status is managed manually. Integrated online payment gateway processing is not included.*

### 📦 Menu & Inventory Management
- Manage restaurant menu items.
- Organize dishes into categories.
- Maintain menu pricing.
- Track stock information.
- Manage inventory from a centralized dashboard.

### 📲 QR-Based Guest Booking
- Generate unique restaurant booking links.
- Create QR codes for reservations.
- Allow guests to book tables without creating an account.
- Share booking links through WhatsApp and social platforms.
- Simplify the guest reservation experience.

### 🔗 Partner Integrations & API
- Channel API key management.
- Booking-source identification.
- External booking integration workflows.
- Secure API key storage using SHA-256 hashing.

---

## 🛠️ Technology Stack

### Frontend
![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite)
![JavaScript](https://img.shields.io/badge/JavaScript-ES6+-F7DF1E?style=flat-square&logo=javascript)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=flat-square&logo=tailwindcss)

### Backend & Database
![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express.js-000000?style=flat-square&logo=express)
![MongoDB](https://img.shields.io/badge/MongoDB-47A248?style=flat-square&logo=mongodb&logoColor=white)
![Mongoose](https://img.shields.io/badge/Mongoose-880000?style=flat-square)

### Tools & Libraries
![JWT](https://img.shields.io/badge/JWT-Authentication-black?style=flat-square&logo=jsonwebtokens)
![Framer Motion](https://img.shields.io/badge/Framer_Motion-Animations-0055FF?style=flat-square)
![Zod](https://img.shields.io/badge/Zod-Validation-3068B7?style=flat-square)

---

## 📸 Application Screenshots

### 📅 Booking Management

![Booking Management](screenshots/bookings.png)

### 🪑 Table Management

![Table Management](screenshots/tables.png)

### 🍔 POS & Billing

![POS and Billing](screenshots/pos.png)

### 📲 QR Booking

![QR Booking](screenshots/qr-booking.png)

---

## 🏗️ System Architecture

```text
             👨‍💼 RESTAURANT ADMIN / STAFF
                        |
                        ▼
              ┌──────────────────┐
              │   React Frontend │
              │    Vite + UI     │
              └────────┬─────────┘
                       |
                       ▼
              ┌──────────────────┐
              │  Express Backend │
              │     Node.js      │
              └────────┬─────────┘
                       |
          ┌────────────┼────────────┐
          |            |            |
          ▼            ▼            ▼
      BOOKINGS       POS/KOT     INVENTORY
          |            |            |
          └────────────┼────────────┘
                       |
                       ▼
              ┌──────────────────┐
              │   Data Storage   │
              │ MongoDB / Engine │
              └──────────────────┘
```

---

## ⚙️ Installation & Setup

### 1. Clone the repository

```bash
git clone https://github.com/madhav-kohli/reserve-bridge.git
```

### 2. Navigate to the project

```bash
cd reserve-bridge
```

### 3. Install dependencies

```bash
npm install
```

### 4. Configure environment variables

Create a `.env` file in the project root using `.env.example` as a reference.

```env
GEMINI_API_KEY=
APP_URL=http://localhost:3000
MONGODB_URI=
HOLD_TTL_SECONDS=300
JWT_SECRET=your_secure_secret
VITE_PUBLIC_BOOKING_URL=
```

Configure the required values according to your environment.

### 5. Start the development server

```bash
npm run dev
```

### 6. Build for production

```bash
npm run build
```

---

## 🔐 Environment Variables

| Variable | Description |
|---|---|
| GEMINI_API_KEY | Gemini API configuration |
| APP_URL | Application URL |
| MONGODB_URI | Database connection string |
| HOLD_TTL_SECONDS | Reservation hold duration |
| JWT_SECRET | JWT signing secret |
| VITE_PUBLIC_BOOKING_URL | Public guest booking URL |

---

## 🌐 Live Application

🚀 **Try ReserveBridge here:**

[https://reserve-bridge.onrender.com/](https://reserve-bridge.onrender.com/)

---

## 🎯 Project Objectives

- Simplify restaurant operations.
- Reduce manual reservation management.
- Improve table and seating organization.
- Streamline order and billing workflows.
- Improve kitchen coordination.
- Centralize restaurant management activities.

---

## 🔮 Future Enhancements

- Integrated online payment gateway.
- Advanced sales analytics.
- Automated inventory alerts.
- Customer loyalty and rewards.
- Multi-branch restaurant management.
- Advanced kitchen display enhancements.

---

## 👨‍💻 Developer

### Madhav Kohli

💻 GitHub: [@madhav-kohli](https://github.com/madhav-kohli)

🚀 Project: [ReserveBridge](https://github.com/madhav-kohli/reserve-bridge)

---

⭐ If you find this project interesting, consider giving it a star!

**🍽️ ReserveBridge — Simplifying Restaurant Operations, One Order at a Time.**
