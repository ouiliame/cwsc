fn setup_token(app: &mut App, owner: &Addr) {
    use tickets::tickets::contract as token;
    let wrapper = ContractWrapper::new(token::execute, token::instantiate, token::query);
    let code = app.store_code(Box::new(wrapper));
    let init = json!({"name":"Tickets","symbol":"TKT","decimals":6});
    app.instantiate_contract(code, owner.clone(), &init, &[], "token", None)
        .unwrap();
}
