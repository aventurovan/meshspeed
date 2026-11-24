// swift-tools-version: 5.9
import PackageDescription

// Nazwa paczki = nazwa npm po przeróbce Capacitora („meshspeed-dfu” → „MeshspeedDfu”)
let package = Package(
    name: "MeshspeedDfu",
    platforms: [.iOS(.v15)],
    products: [
        .library(name: "MeshspeedDfu", targets: ["MeshDfuPlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", from: "8.0.0"),
        .package(url: "https://github.com/NordicSemiconductor/IOS-DFU-Library", exact: "4.17.0")
    ],
    targets: [
        .target(
            name: "MeshDfuPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm"),
                .product(name: "NordicDFU", package: "IOS-DFU-Library")
            ],
            path: "ios/Sources/MeshDfuPlugin")
    ]
)
