permit (
    principal,
    action == Action::"read",
    resource == Board::"delhi"
) when {
    principal == Role::"parent" || principal == Role::"admin"
};

permit (
    principal == Role::"admin",
    action in [Action::"preview", Action::"publish", Action::"reset"],
    resource == Board::"delhi"
);
